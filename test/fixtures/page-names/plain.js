/** @param {{ a?: number }} [o] */
export const plain = (o = {}) => [LOST_IN_JS, o.b, $("#box"), Bun.version];
