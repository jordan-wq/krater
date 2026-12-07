// The design system page and the "Preview ... state" switchers are for us, not for visitors:
// `npm run dev` has them, `npm run build` does not.
export const SHOW_DEV_TOOLS = process.env.NODE_ENV === 'development';
