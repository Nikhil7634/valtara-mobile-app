/* Phone app: browser downloads do not work, so save the file and open the share sheet. */
(function () {
  var C = window.Capacitor;
  if (!C || !C.isNativePlatform()) return;
  var FS = C.Plugins.Filesystem, Share = C.Plugins.Share;
  function base64(blob) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(r.result.split(',')[1] || ''); };
      r.onerror = rej;
      r.readAsDataURL(blob);
    });
  }
  VPT.u.download = async function (blob, name) {
    try {
      var path = name.replace(/[\\/:*?"<>|#%]/g, '_'), size = 3 * 256 * 1024;
      await FS.writeFile({ path: path, directory: 'CACHE', data: await base64(blob.slice(0, size)) });
      for (var i = size; i < blob.size; i += size) {
        await FS.appendFile({ path: path, directory: 'CACHE', data: await base64(blob.slice(i, i + size)) });
      }
      var f = await FS.getUri({ path: path, directory: 'CACHE' });
      await Share.share({ title: name, files: [f.uri] });
    } catch (e) {
      if (!/cancel/i.test(e.message || '')) alert('Could not save the file: ' + e.message);
    }
  };
})();
