/* Radar tiles redrawn in a calmer style (radar.js loads them through a "wx://" map protocol).
 * Every tile pixel is one colour of IEM's N0Q scale (dBZ -32 to 95 in 0.5 steps), so the colour gives
 * back the exact reflectivity. Weak echoes (ground clutter, haze) are dropped, the field is softened a
 * little so rain has feathered edges, and it is redrawn with a smooth palette where light rain is
 * see-through and heavy rain solid. */
(function (root) {
  var RAMP = "85718f85728f86738d87758b87768b887789897987897a878a7b858b7d848b7e848c7f828d81808d82808e837e8f847c8f857c90877b918879918979928b77938d759691539894579b975b9d9a60a09d64a3a068a5a36da8a671aaa976adac7ab0af7eb2b283b7b88cbabb90bdbe94bfc199c2c49dc4c7a2c7caa6cacdaaccd0afd2d4b4cfd2b4c9ccb4c6c9b4c3c7b4c0c4b4bdc1b4b9beb4b6bbb4b3b9b4b0b6b4adb3b4aab0b4a4abb4a0a8b49da5b49aa2b497a0b4949db4919ab4949bb59098b48c95b38892b2808cb07c89af7886ae7483ac7080ab6c7daa6779a96376a85f73a75b70a6576da44f67a24b64a14761a0435e9f415b9e4361a24568a6486faa4a76ae4d7db24f84b6518bbb5699c3599fc75ba6cb5eadcf60b4d462bbd865c2dc67c9e06ad0e46fd6e868d6d759d6b352d6a24bd69043d67e3cd66d35d65b11d51811d11710cd1710c81610c4160fbc150fb7140eb3140eaf130eab130da6120da2120d9e110c99110c95100c91100b880f0b840e0a800e0a7c0d0a770d09730c096f0c096b0b08660b08620a095e09327308467d085b88076f9207849d0698a806adb205c1bd05d6c704ead204ffe200ffd800ffd300ffce00ffc900ffc400ffc000ffbb00ffb600ffb100ffac00ffa700ffa200ff9900ff9400ff8f00ff8a00ff8500ff8000ff0000f80000f10000ea0000e30000d50000cd0000c60000bf0000b80000b10000aa0000a300009b00009400008d00007f0000780000710000fffffffff5ffffeaffffdfffffd4ffffc9ffffbeffffb3ffff9dffff92ffff75fffc6bfdf960faf656f7f34bf4f040f1ed36efea2bece720e9e10be3b200ffac00fca400f79b00f49300ef8800ea8300e87900e27200dd6900db05ecf005ebf005eaf005dde005dce005dbe005cdd005ccd004bdc004bcc004bbc004aeb004adb0049ea0049da0049ca0038e90038d90038c90037e80037d80036f70036e70036d70025f60025e60024f50024e50024d50023f40023e40023d40013030012f30012020011f20011e203a67b53a66b53a65b53a64b53a63b53a62b5";
  var toDbz = new Map();
  for (var i = 0; i < RAMP.length / 6; i++) toDbz.set(parseInt(RAMP.substr(i * 6, 6), 16), -32 + i * 0.5);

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

  // Recolour one tile's ImageData in place.
  function restyle(img) {
    var px = img.data, w = img.width, h = img.height, field = new Float32Array(w * h);
    for (var i = 0, p = 0; i < field.length; i++, p += 4) {
      var v = px[p + 3] ? toDbz.get((px[p] << 16) | (px[p + 1] << 8) | px[p + 2]) : undefined;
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
  function restyledTile(url, signal) {
    return fetch(url, { signal: signal })
      .then(function (r) { if (!r.ok) throw new Error("tile " + r.status); return r.blob(); })
      .then(function (b) { return createImageBitmap(b); })
      .then(function (bmp) {
        var c = canvas(bmp.width, bmp.height), ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(bmp, 0, 0);
        ctx.putImageData(restyle(ctx.getImageData(0, 0, bmp.width, bmp.height)), 0, 0);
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

  root.ManeRadarStyle = { restyle: restyle, restyledTile: restyledTile, legend: legend };
})(window);
