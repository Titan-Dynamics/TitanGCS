/** The plugins that come with the app. Every other one is a folder in the data folder's plugins (docs/plugins.md). */
import { API, type Manifest, type Plugin } from '../api.ts'
import * as glide from './glide.ts'

export interface Bundled { id: string; manifest: Manifest; plugin: Plugin }
type Own = Omit<Manifest, 'main' | 'api'>
const of = (id: string, m: { manifest: Own; plugin: Plugin }): Bundled => ({ id, manifest: { ...m.manifest, api: API, main: 'index.js' }, plugin: m.plugin })
/** Glide Range: where it can glide to, and the example of the whole interface. Off until it is turned on, as every plugin is. */
export const bundled: readonly Bundled[] = [of('glide', glide)]
