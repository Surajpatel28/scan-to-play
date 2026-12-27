// What each phone can usually play without converting. The phone asks for a conversion if this is wrong.
const PHONES = [
  ['iphone', 'iPhone 17', 1, 1], ['iphone', 'iPhone 16', 1, 1], ['iphone', 'iPhone 15 Pro', 1, 1], ['iphone', 'iPhone 15', 1, 0],
  ['iphone', 'iPhone 14', 1, 0], ['iphone', 'iPhone 13', 1, 0], ['iphone', 'iPhone 12', 1, 0], ['iphone', 'iPhone 11', 1, 0],
  ['iphone', 'iPhone SE', 1, 0], ['iphone', 'iPhone X, XR or XS', 1, 0], ['iphone', 'Older or not sure', 0, 0],
  ['android', 'Samsung Galaxy S or Z', 1, 1], ['android', 'Samsung Galaxy A, M or F', 1, 0], ['android', 'Google Pixel', 1, 1],
  ['android', 'OnePlus', 1, 0], ['android', 'Xiaomi, Redmi or Poco', 1, 0], ['android', 'vivo or iQOO', 1, 0], ['android', 'OPPO or realme', 1, 0],
  ['android', 'Motorola', 1, 0], ['android', 'Nothing', 1, 0], ['android', 'Another or not sure', 0, 0]
].map(([kind, name, hevc, av1]) => ({ id: (kind + '-' + name).toLowerCase().replace(/[^a-z0-9]+/g, '-'), kind, name, hevc: !!hevc, av1: !!av1 }));
if (typeof module !== 'undefined') module.exports = PHONES;
