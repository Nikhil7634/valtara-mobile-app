(function () {
  var list = document.getElementById('list'), q = document.getElementById('q');
  function draw() {
    var v = q.value.trim().toLowerCase(), groups = {};
    list.innerHTML = '';
    TOOLS.filter(function (t) { return (t.n + ' ' + t.d).toLowerCase().indexOf(v) > -1; })
      .forEach(function (t) { (groups[t.c] = groups[t.c] || []).push(t); });
    Object.keys(groups).forEach(function (c) {
      var h = document.createElement('h2'), g = document.createElement('div');
      h.className = 'cat'; h.textContent = c.replace(/-/g, ' ').replace('pdf', 'PDF');
      g.className = 'grid';
      groups[c].forEach(function (t) {
        var a = document.createElement('a');
        a.className = 'card'; a.href = 'tool.html?t=' + t.s; a.textContent = t.n;
        g.appendChild(a);
      });
      list.append(h, g);
    });
    if (!list.children.length) list.textContent = 'No tools found';
  }
  q.addEventListener('input', draw);
  draw();
})();
