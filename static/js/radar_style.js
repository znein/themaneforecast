/* Radar tiles redrawn in a calmer style (radar.js loads them through a "wx://" map protocol).
 * Every tile pixel is one colour of IEM's N0Q scale (dBZ -32 to 95 in 0.5 steps), so the colour gives
 * back the exact reflectivity. Weak echoes (ground clutter, haze) are dropped, the field is softened a
 * little so rain has feathered edges, and it is redrawn with a smooth palette where light rain is
 * see-through and heavy rain solid.
 * NOAA's radar (the backup while IEM is down) uses its own colours; noaaDbz turns those back into dBZ so
 * they are redrawn the same way. */
(function (root) {
  var RAMP = "85718f85728f86738d87758b87768b887789897987897a878a7b858b7d848b7e848c7f828d81808d82808e837e8f847c8f857c90877b918879918979928b77938d759691539894579b975b9d9a60a09d64a3a068a5a36da8a671aaa976adac7ab0af7eb2b283b7b88cbabb90bdbe94bfc199c2c49dc4c7a2c7caa6cacdaaccd0afd2d4b4cfd2b4c9ccb4c6c9b4c3c7b4c0c4b4bdc1b4b9beb4b6bbb4b3b9b4b0b6b4adb3b4aab0b4a4abb4a0a8b49da5b49aa2b497a0b4949db4919ab4949bb59098b48c95b38892b2808cb07c89af7886ae7483ac7080ab6c7daa6779a96376a85f73a75b70a6576da44f67a24b64a14761a0435e9f415b9e4361a24568a6486faa4a76ae4d7db24f84b6518bbb5699c3599fc75ba6cb5eadcf60b4d462bbd865c2dc67c9e06ad0e46fd6e868d6d759d6b352d6a24bd69043d67e3cd66d35d65b11d51811d11710cd1710c81610c4160fbc150fb7140eb3140eaf130eab130da6120da2120d9e110c99110c95100c91100b880f0b840e0a800e0a7c0d0a770d09730c096f0c096b0b08660b08620a095e09327308467d085b88076f9207849d0698a806adb205c1bd05d6c704ead204ffe200ffd800ffd300ffce00ffc900ffc400ffc000ffbb00ffb600ffb100ffac00ffa700ffa200ff9900ff9400ff8f00ff8a00ff8500ff8000ff0000f80000f10000ea0000e30000d50000cd0000c60000bf0000b80000b10000aa0000a300009b00009400008d00007f0000780000710000fffffffff5ffffeaffffdfffffd4ffffc9ffffbeffffb3ffff9dffff92ffff75fffc6bfdf960faf656f7f34bf4f040f1ed36efea2bece720e9e10be3b200ffac00fca400f79b00f49300ef8800ea8300e87900e27200dd6900db05ecf005ebf005eaf005dde005dce005dbe005cdd005ccd004bdc004bcc004bbc004aeb004adb0049ea0049da0049ca0038e90038d90038c90037e80037d80036f70036e70036d70025f60025e60024f50024e50024d50023f40023e40023d40013030012f30012020011f20011e203a67b53a66b53a65b53a64b53a63b53a62b5";
  var toDbz = new Map();
  for (var i = 0; i < RAMP.length / 6; i++) toDbz.set(parseInt(RAMP.substr(i * 6, 6), 16), -32 + i * 0.5);

  function iemDbz(r, g, b) { return toDbz.get((r << 16) | (g << 8) | b); }

  // NOAA opengeo conus_bref_qcd: one colour per 0.5 dBZ. Most are found in NOAA's legend strip
  // (500 px, dBZ = 0.2 x - 27.42; "------" is a gap). The legend smears the orange band, so oranges
  // (255, g, 0) are placed by g: 226..177 is 37.5..42.5 dBZ in steps of 5, 177..18 is 42.5..47.
  var NOAA_LEGEND = "8d817f8d827d8e827b8e837a8e84788f84768f857490867290867090876f91876d91886b918969928a68928a66938b64938b62938c60938d5e948d5d948e5b958f59958f579590569590549692549793569994589a95599b975c9c985d9d9a5f9e9b619f9c63a09d65a29f67a3a069a4a16ba5a36da6a46fa7a570a8a773a9a874aba976acaa78adac7aaead7cafaf7eb0b080b1b182b2b284b4b486b5b588b6b78ab7b88cb9b98ebabb8fbcbc92bdbd93bebf96bfc097c1c299c2c39bc3c49dc4c59fc6c7a1c7c8a3c8caa5c9cba7cbcca9ccceabcecfadced0afd0d2b1d1d3b3d1d3b4d0d2b4cfd1b4cdd0b4cccfb4cacdb4c9ccb4c8cbb4c6cab4c5c8b4c4c7b4c2c6b4c1c5b4bfc3b4bec3b4bdc1b4bcc0b4babfb4b9beb4b7bcb4b6bbb4b4bab4b3b9b4b2b8b4b1b7b4afb5b4aeb4b4adb3b4acb2b4abb1b4aab0b4a8afb4a8aeb4a6acb4a5acb4a4aab4a3aab4a2a8b4a1a7b49fa6b49fa5b59da4b49ca3b59ba2b49aa1b599a0b4989fb5979db5969db5949bb5939ab59199b48f97b48d95b38b94b38993b28791b28590b1838eb1818db07f8bb07d8aaf7b88ae7987ae7886ad7584ad7483ac7181ac7080ab6d7eab6c7daa6a7baa687aa96678a86477a86275a86175a75f73a75e73a75d71a65c71a65a6fa5596fa5586ea5576da5556ca4546ba4536aa35269a35068a24f67a24e66a24d65a24b64a14a63a14862a04761a04660a0455f9f435e9f4460a04462a24666a44769a5486ca8496fa94a72ab4b75ad4c79af4d7cb14e7fb34f82b55085b75188b9538cbb538fbd5592bf5695c05798c2589bc4599fc65aa2c85ba5ca5ca8cc5dabce5dadce5dafcc5db1ca5cb3c95cb4c75bb6c55bb7c35ab9c15abbbf59bcbe59bebc58c0ba58c1b857c3b757c5b557c6b356c8b156caaf55cbad55cdac54ceaa54d0a853d2a653d4a552d5a351d69f4ed6994bd69448d68e46d68843d68240d67d3dd6773bd67238d66c35d66632d66030d65b2dd6552bd65028d64a25d64422d63e20d6391dd6331ad62d17d62815d62212d61c0fd6170ed4140ed1140dce130ecb130dc8130dc5130dc1120dbf120dbb120db8120cb5120db2120caf110cac110ca8110ca6110ca2100c9f100b9c100c99100b96100b93100b8f0f0b8d0f0b890f0b870f0b850e0b840e0a820e0b800e0a7e0d0a7d0d0a7b0d0a7a0d0a780c0a760c0a740c0a730c0a710b0a700b096e0b0a6c0b096a0a09690a09670a09660a09640a09620a096009095f090e6008186608216b082b70083575073f7b074980065386065c8b066690067095057a9b0584a0048ea50497aa04a1b003abb503b5ba03bfbf02c9c502d2ca01dccf01e6d501f0da01fadf00ffe101fddf03fddd05fcdb06fbd908fad70afad60cf8d40df8d210f7d011f6ce13f5cc15f4ca17f3c819f3c71bf2c51cf1c31ef0c120efbf22eebd24eebb26edb927ecb829ebb52beab42deab32debb32becb229edb327eeb225efb324efb222f0b220f1b21ef2b21df2b21af4b219f4b217f5b215f6b213f7b211f8b10ff9b20ef9b10cfab10afbb108fcb106fdb104feb103feb101fd0000f90101f60202f20202ee0303ea0303e70404e30505df0506db0606d80707d40708d00808cc0809c9090ac50a0ac20b0bbe0b0cba0c0cb60c0db30d0eaf0d0eab0e0fa70f10a41011a20f10a30f10a30e0fa40e0fa40d0ea50c0da60c0ca60b0ca70a0ba80a0aa8090aa90909a90808aa0708aa0607ab0606ac0505ac0505ad0404ae0304ae0303af0202af0101b00101b00000fefcfffdf6fffcf1fffbebfefae6fef9e0fef8dbfef6d5fef5d0fef4cafef3c5fef2bffdf1b9fdf0b4fdefaefdeda8fdeca3fdeb9dfdea98fde992fce88dfce787fce682fce47cfce377fce374fce574fce574fce774fce874fce974fdea74fceb74fdec74fdee74fdee74fdf074fdf174fdf275fef374fdf475fef574fef775fef774fef975fefa75fefb75fffc75fefd75fffe75ffaa00fba700f9a400f8a000f69d00f49900f29600f19300ef9000ee8c00ec8900ea8600e88200e77f00e57c00e47800e27500e07200de6f00dd6b00db6800da6400d86100d65e00d45b00d3";
  var noaaLeg = [], noaaCache = new Map();
  for (i = 0; i < NOAA_LEGEND.length / 6; i++) {
    var hx = NOAA_LEGEND.substr(i * 6, 6);
    if (hx !== "------") { var n = parseInt(hx, 16); noaaLeg.push([n >> 16, (n >> 8) & 255, n & 255, 0.2 * i - 27.42]); }
  }
  function noaaDbz(r, g, b) {
    var key = (r << 16) | (g << 8) | b, v = noaaCache.get(key);
    if (v !== undefined) return v;
    if (r === 255 && b === 0 && g > 0 && g <= 230) v = g >= 177 ? 37.5 + (226 - g) / 10 : 42.5 + (177 - g) / 35.3;
    else {
      for (var j = 0, best = Infinity; j < noaaLeg.length; j++) {
        var L = noaaLeg[j], d = (L[0] - r) * (L[0] - r) + (L[1] - g) * (L[1] - g) + (L[2] - b) * (L[2] - b);
        if (d < best) { best = d; v = L[3]; }
      }
    }
    v = Math.round(v * 2) / 2;
    noaaCache.set(key, v);
    return v;
  }

  var FLOOR = 8;    // dBZ: below this is mostly clutter, haze or drizzle that never reaches the ground
  // dBZ, r, g, b, alpha. Colours between stops blend smoothly.
  var STOPS = [
    [FLOOR, 110, 200, 255, 0.45],
    [18, 80, 190, 255, 0.70],
    [26, 70, 215, 150, 0.82],
    [33, 120, 225, 70, 0.88],
    [39, 245, 220, 60, 0.93],
    [45, 255, 160, 40, 0.96],
    [52, 245, 75, 55, 0.98],
    [59, 220, 45, 120, 1.00],
    [66, 195, 90, 235, 1.00]
  ];
  // Lookup table in tenths of a dBZ from FLOOR to 75.
  var LUT = [];
  for (var d = FLOOR * 10; d <= 750; d++) {
    var z = d / 10, k = 0;
    while (k < STOPS.length - 2 && z > STOPS[k + 1][0]) k++;
    var a = STOPS[k], b = STOPS[k + 1], t = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0])));
    LUT.push([0, 1, 2, 3].map(function (j) { var v = a[j + 1] + (b[j + 1] - a[j + 1]) * t; return j < 3 ? Math.round(v) : Math.round(v * 255); }));
  }

  var EMPTY = FLOOR - 6;   // what "no echo" counts as while softening, so rain edges fade out
  function blur(src, w, h) {        // one pass of a 3x3 [1 2 1] blur, edges clamped
    var out = new Float32Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var s = 0, n = 0;
      for (var dy = -1; dy <= 1; dy++) {
        var yy = Math.min(h - 1, Math.max(0, y + dy));
        for (var dx = -1; dx <= 1; dx++) {
          var xx = Math.min(w - 1, Math.max(0, x + dx)), wt = (dx ? 1 : 2) * (dy ? 1 : 2);
          s += src[yy * w + xx] * wt; n += wt;
        }
      }
      out[y * w + x] = s / n;
    }
    return out;
  }

  // Recolour one tile's ImageData in place. decode turns a pixel's colour into dBZ (IEM's by default).
  function restyle(img, decode) {
    decode = decode || iemDbz;
    var px = img.data, w = img.width, h = img.height, field = new Float32Array(w * h);
    for (var i = 0, p = 0; i < field.length; i++, p += 4) {
      var v = px[p + 3] > 200 ? decode(px[p], px[p + 1], px[p + 2]) : undefined;
      field[i] = v === undefined || v < FLOOR - 3 ? EMPTY : v;
    }
    field = blur(field, w, h);
    for (i = 0, p = 0; i < field.length; i++, p += 4) {
      var z = field[i];
      if (z < FLOOR) { px[p + 3] = 0; continue; }
      var c = LUT[Math.min(LUT.length - 1, Math.round(z * 10) - FLOOR * 10)];
      px[p] = c[0]; px[p + 1] = c[1]; px[p + 2] = c[2]; px[p + 3] = c[3];
    }
    return img;
  }

  function canvas(w, h) {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
    var c = document.createElement("canvas"); c.width = w; c.height = h; return c;
  }
  function toBlob(c) {
    return c.convertToBlob ? c.convertToBlob({ type: "image/png" })
      : new Promise(function (res) { c.toBlob(res, "image/png"); });
  }

  // Fetch a tile, restyle it, and hand back PNG bytes.
  function restyledTile(url, signal, decode) {
    return fetch(url, { signal: signal })
      .then(function (r) { if (!r.ok) throw new Error("tile " + r.status); return r.blob(); })
      .then(function (b) { return createImageBitmap(b); })
      .then(function (bmp) {
        var c = canvas(bmp.width, bmp.height), ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(bmp, 0, 0);
        ctx.putImageData(restyle(ctx.getImageData(0, 0, bmp.width, bmp.height), decode), 0, 0);
        return toBlob(c);
      })
      .then(function (b) { return b.arrayBuffer(); });
  }

  // CSS gradient of the palette, for the legend.
  function legend() {
    var lo = FLOOR, hi = STOPS[STOPS.length - 1][0];
    return "linear-gradient(90deg," + STOPS.map(function (s) {
      return "rgba(" + s[1] + "," + s[2] + "," + s[3] + "," + Math.max(s[4], 0.45) + ") " + Math.round((s[0] - lo) / (hi - lo) * 100) + "%";
    }).join(",") + ")";
  }

  root.ManeRadarStyle = { restyle: restyle, restyledTile: restyledTile, legend: legend, noaaDbz: noaaDbz };
})(window);
