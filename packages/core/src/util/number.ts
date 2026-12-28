/** Numbers rounded for showing. */

/**
 * `x` to `digits` significant digits (1 to 100), as a number: Number(x.toPrecision(digits)). NaN and the infinities
 * stay as they are, and -0 becomes 0. A parameter's 7 digits are `roundFloat` (params/param.ts), its text `formatParam`.
 */
export const significant = (x: number, digits: number): number => Number(x.toPrecision(digits))
