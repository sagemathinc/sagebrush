/** How a model's address is asked. One that begins with http:// (this computer, or one in the person's own network) is asked directly,
 *  whatever HTTP_PROXY says. One with https:// goes as this computer is set, but to this very computer directly too. (`false` is Bun's; its types don't know it: test-openmodel-address) */
export const directly = (url: RequestInfo | URL): object => {
  try {
    const { protocol, hostname } = new URL(url instanceof Request ? url.url : url);
    return protocol === "http:" || /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/i.test(hostname) ? { proxy: false } : {};
  } catch { return {}; }
};
