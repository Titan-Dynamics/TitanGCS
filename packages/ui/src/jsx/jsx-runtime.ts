/** React's, with the texts in the language chosen: translate.ts. */
import * as react from 'react/jsx-runtime'
import { translate } from './translate.ts'

export { Fragment } from 'react/jsx-runtime'
export const jsx: typeof react.jsx = (type, props, key) => react.jsx(type, translate(type, props as Record<string, unknown>), key)
export const jsxs: typeof react.jsxs = (type, props, key) => react.jsxs(type, translate(type, props as Record<string, unknown>), key)
