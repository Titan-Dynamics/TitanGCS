/** The same for the app from source: translate.ts. */
import * as react from 'react/jsx-dev-runtime'
import { translate } from './translate.ts'

export { Fragment } from 'react/jsx-dev-runtime'
export const jsxDEV: typeof react.jsxDEV = (type, props, ...rest) => react.jsxDEV(type, translate(type, props as Record<string, unknown>), ...rest)
