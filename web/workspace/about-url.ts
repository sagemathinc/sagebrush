/** What Sagebrush is, and where to start: the notebook page's landing view, at that page's own address. */
export const aboutUrl = () => (typeof location !== "undefined" && location.pathname === "/notebook" ? "/notebook" : "/") + "?home";
