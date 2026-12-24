// The end of the page, for a chat that is read from the bottom up.

export const pageEnd = () => document.documentElement.scrollHeight
export const gapToEnd = () => pageEnd() - window.scrollY - window.innerHeight
/** Resting on the end, give or take a rounding pixel. */
export const atEnd = () => gapToEnd() < 2
