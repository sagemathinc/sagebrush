// For a test of what the page does with a message, typed into the plain box: the Markdown editor, which takes the box over
// from the first key on in the next UI, has suites of its own (test-agents-md-editor.mjs). `send`: the page's CDP.
export const plainBox = (send) => send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.getItem("sagebrush-md-editor") ?? localStorage.setItem("sagebrush-md-editor", "0"); } catch {}` });
