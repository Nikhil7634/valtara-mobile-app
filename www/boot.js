(function () {
  var slug = new URLSearchParams(location.search).get('t');
  var t = TOOLS.find(function (x) { return x.s === slug; }) || TOOLS[0];
  var libs = { pdflib: 'pdf-lib.min.js', pdfjs: 'pdf.min.js', pdfjs_worker: 'pdf.worker.min.js', jspdf: 'jspdf.umd.min.js', html2canvas: 'html2canvas.min.js', mammoth: 'mammoth.browser.min.js', xlsx: 'xlsx.full.min.js', jszip: 'jszip.min.js', pptx: 'pptxgen.bundle.js' };
  Object.keys(libs).forEach(function (k) { libs[k] = 'vendor/' + libs[k]; });
  window.VPT_CFG = { libs: libs };
  var el = document.querySelector('.vpt-tool');
  el.dataset.engine = t.e; el.dataset.preset = t.p; el.dataset.title = t.n;
  document.getElementById('name').textContent = t.n;
})();
