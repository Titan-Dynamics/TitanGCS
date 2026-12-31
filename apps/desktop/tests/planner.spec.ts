import type { Page } from '@playwright/test'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, go, resize, shot, test } from './app.ts'

const open = async (page: Page) => {
  await go(page, 'SETTINGS')
  await expect(page.getByRole('heading', { name: 'TitanGCS Settings', level: 1 })).toBeVisible()
}
const pick = async (page: Page, name: string, option: string) => {
  await page.getByRole('combobox', { name, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
  await expect(page.getByRole('combobox', { name, exact: true })).toHaveText(option)
}

test('settings are kept, a profile brings them back, and a canceled question changes nothing', async ({ started: { page } }) => {
  await open(page)
  await shot(page, 'planner')
  await pick(page, 'Altitude', 'Feet')
  await page.getByRole('radio', { name: 'Fast' }).click()
  await expect(page.getByRole('combobox', { name: 'Attitude rate' })).toHaveText('8 Hz')
  await expect(page.getByRole('combobox', { name: 'Sensors rate' })).toHaveText('4 Hz')
  await pick(page, 'RC rate', 'Off')
  await expect(page.getByRole('radio', { checked: true, name: /Fast|Medium|Slow/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('textbox', { name: /Save the current settings/ }).fill('a b')
  await expect(page.getByText(/can only contain letters/)).toBeVisible()
  await page.getByRole('textbox', { name: /Save the current settings/ }).fill('Field')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText("Configuration saved as 'Field'.")).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('combobox', { name: 'Profile' })).toHaveText('Field')

  await page.getByRole('checkbox', { name: 'Enable speech' }).click()
  const battery = page.getByRole('checkbox', { name: 'Battery warning' })
  await battery.click()
  await page.getByRole('textbox', { name: 'What do you want it to say?' }).press('Enter')
  await page.getByRole('textbox', { name: 'What Voltage do you want to warn at?' }).press('Escape')
  await expect(battery).not.toBeChecked()
  await page.getByRole('checkbox', { name: 'Altitude warning' }).click()
  await page.getByRole('textbox', { name: 'What do you want it to say?' }).press('Enter')
  const height = page.getByRole('textbox', { name: /What altitude do you want to warn at\?.* in ft/ })
  await expect(height).toHaveValue('6.56')
  await height.fill('32.808399')
  await height.press('Enter')
  await expect(page.getByRole('checkbox', { name: 'Altitude warning' })).toBeChecked()
  await page.getByRole('button', { name: 'All settings', exact: true }).click()
  const all = page.getByRole('dialog', { name: 'All settings' })
  await all.getByRole('textbox', { name: 'Find a setting' }).fill('speechaltheight')
  await expect(all.getByText('10', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
})

test('another profile changes what was open already', async ({ started: { page, userData } }) => {
  await writeFile(join(userData, 'settings_Other.json'), JSON.stringify({
    CoT_share: 'False', offline: 'True', altunits: 'Feet', distunits: 'Feet', TXT_WPRad: '77', TXT_DefaultAlt: '123', FPaltmode: '0', TXT_homelat: '45.98', TXT_homelng: '7.76', TXT_homealt: '9000',
    Interface_Minimized: JSON.stringify([{ id: 'nmea', title: 'NMEA' }]),
  }))
  const plan = async (radius: string, alt: string, frame: string) => {
    await go(page, 'PLAN')
    await expect(page.getByRole('spinbutton', { name: 'WP Radius' })).toHaveValue(radius)
    await expect(page.getByRole('spinbutton', { name: 'Default Alt' })).toHaveValue(alt)
    await expect(page.getByRole('combobox', { name: 'Altitude frame' })).toHaveText(frame)
  }
  await plan('30', '100', 'Relative')
  await open(page)
  await pick(page, 'Profile', 'Other')
  await expect(page.getByRole('combobox', { name: 'Altitude', exact: true })).toHaveText('Feet')
  const bar = page.getByRole('group', { name: 'Minimized windows' })
  await expect(bar.getByRole('button', { name: 'NMEA' })).toBeVisible()
  await plan('77', '123', 'Absolute')
  await expect(page.getByRole('button', { name: /Home 45\.98/ })).toBeVisible()
  await open(page)
  await pick(page, 'Profile', 'Default')
  await expect(bar).toHaveCount(0)
  await plan('30', '100', 'Relative')
  await expect(page.getByRole('button', { name: 'Home Not set' })).toBeVisible()
})

test('SETUP and CONFIG can be behind a password', async ({ started: { page } }) => {
  await open(page)
  const tick = page.getByRole('checkbox', { name: /Password protect/ })
  await tick.click()
  await page.getByLabel('Please enter a password').press('Escape')
  await expect(tick).not.toBeChecked()
  await tick.click()
  await page.getByLabel('Please enter a password').fill('fly')
  await page.keyboard.press('Enter')
  await expect(tick).toBeChecked()
  await go(page, 'FLY')
  await go(page, 'SETUP')
  await page.getByLabel('Please enter your password').fill('wrong')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Bad Password' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('main', { name: 'FLY' })).toBeVisible()
  await go(page, 'SETTINGS')
  await page.getByLabel('Please enter your password').fill('fly')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'TitanGCS Settings', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await resize(page, 1024, 700)
  await shot(page, 'planner-light-1024')
})

test('Storage deletes what it says, once it is asked for', async ({ started: { page, userData } }) => {
  const srtm = join(userData, 'TitanGCS', 'srtm')
  await mkdir(srtm, { recursive: true })
  for (const name of ['N45E007.hgt', 'mine.tif']) await writeFile(join(srtm, name), Buffer.alloc(2 * 2 ** 20))
  await open(page)
  await expect(page.getByText('2.0 MB', { exact: true })).toBeVisible()
  const remove = page.getByRole('button', { name: 'Delete terrain' }), ask = page.getByRole('alertdialog', { name: 'Delete terrain' })
  await remove.click()
  await ask.getByRole('button', { name: 'Cancel' }).click()
  expect(await readdir(srtm)).toHaveLength(2)
  await remove.click()
  await ask.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('Freed 2.0 MB')).toBeVisible()
  await expect(remove).toBeDisabled()
  expect(await readdir(srtm)).toEqual(['mine.tif'])
})
