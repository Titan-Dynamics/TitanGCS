import type { Page } from '../shell/PagedScreen.tsx'

const found = import.meta.glob<{ pages: Page[] }>('./pages/**/*.page.ts', { eager: true })
/** the section of SETUP they are listed under, between Hardware and Optional */
export const CONFIG_SECTION = 'Software'
/**
 * TP SoftwareConfig.cs, its list in its order. By the maintainer they are a section of SETUP and no screen of their own:
 * their places come after Hardware's, which end at 240, and before Optional's, which start at 300. What was
 * its Planner page is the screen `settings`. One that names a section of its own is under that, at the place it gives:
 * MAVFtp, which the maintainer has under Advanced.
 */
export const configPages: readonly Page[] = Object.values(found).flatMap((m) => m.pages).map((p) => (p.section ? p : { ...p, section: CONFIG_SECTION, order: 250 + p.order / 2 }))
