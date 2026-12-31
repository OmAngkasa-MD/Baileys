export const BufferJSON = {
    replacer: (_k, v) => (Buffer.isBuffer(v) || v?.type === 'Buffer' ? { type: 'Buffer', data: Buffer.from(v?.data || v).toString('base64') } : v),
    reviver: (_k, v) => (v?.type === 'Buffer' ? Buffer.from(v.data, 'base64') : v)
};
