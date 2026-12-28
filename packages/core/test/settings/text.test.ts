import { expect, it } from 'vitest'
import { parseConfigXml } from '../../src/settings/config-xml.ts'
import { formatSetting, parseSetting } from '../../src/settings/text.ts'

it('reads a setting as its fallback\'s type, or the fallback', () => {
  expect([parseSetting(' True ', false), parseSetting('FALSE', true), parseSetting('yes', true), parseSetting(undefined, true)]).toEqual([true, false, true, true])
  expect([parseSetting(' 1.5 ', 0), parseSetting('', 7), parseSetting(' ', 7), parseSetting('x', 7), parseSetting('Infinity', 7), parseSetting(undefined, 7)]).toEqual([1.5, 7, 7, 7, 7, 7])
  expect([parseSetting(' a ', ''), parseSetting(undefined, 'b')]).toEqual([' a ', 'b'])
})
it('writes booleans as True and False', () => {
  expect([formatSetting(true), formatSetting(false), formatSetting(0.1), formatSetting(-3), formatSetting('x')]).toEqual(['True', 'False', '0.1', '-3', 'x'])
  for (const v of [true, false, 12.25, 'text']) expect(parseSetting(formatSetting(v), v)).toBe(v)
})
it('reads a build\'s config.xml', () => {
  expect(parseConfigXml('<?xml version="1.0" encoding="utf-8"?>\n<Config>\n  <distunits>Feet</distunits>\n  <a____b>x &amp; &lt;y&gt; &#176;&#xB0;</a____b>\n  <empty />\n  <none></none>\n</Config>'))
    .toEqual({ distunits: 'Feet', 'a/b': 'x & <y> °°', empty: '', none: '' })
})
