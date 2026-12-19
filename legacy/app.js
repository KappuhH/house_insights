(function () {
  const floors = window.FLOORS;
  const tabs = document.getElementById("tabs");
  const planEl = document.getElementById("plan");
  const img = document.getElementById("plan-img");
  const markers = document.getElementById("markers");
  const list = document.getElementById("detail-list");
  const emptyHint = document.getElementById("empty-hint");
  const floorTitle = document.getElementById("floor-title");
  const dlg = document.getElementById("detail-dialog");
  const editMode = new URLSearchParams(location.search).has("edit");

  floors.forEach((floor) => {
    const b = document.createElement("button");
    b.textContent = floor.name;
    b.setAttribute("role", "tab");
    b.dataset.id = floor.id;
    b.addEventListener("click", () => { location.hash = floor.id; });
    tabs.appendChild(b);
  });

  function show(id) {
    const floor = floors.find((f) => f.id === id) || floors[0];
    tabs.querySelectorAll("button").forEach((b) =>
      b.setAttribute("aria-selected", String(b.dataset.id === floor.id)));
    img.src = floor.image;
    img.alt = "Plattegrond " + floor.name;
    floorTitle.textContent = floor.name;
    markers.innerHTML = "";
    list.innerHTML = "";
    floor.details.forEach((d) => {
      const m = document.createElement("button");
      m.className = "marker";
      m.textContent = d.number;
      m.style.left = d.x + "%";
      m.style.top = d.y + "%";
      m.title = d.title;
      m.addEventListener("click", () => openDetail(d));
      markers.appendChild(m);

      const li = document.createElement("li");
      const a = document.createElement("button");
      a.innerHTML = '<span class="num"></span><span class="t"></span>';
      a.querySelector(".num").textContent = d.number;
      a.querySelector(".t").textContent = d.title;
      a.addEventListener("click", () => openDetail(d));
      li.appendChild(a);
      list.appendChild(li);
    });
    emptyHint.hidden = floor.details.length > 0;
  }

  function openDetail(d) {
    document.getElementById("dlg-num").textContent = d.number;
    document.getElementById("dlg-title").textContent = d.title;
    document.getElementById("dlg-desc").textContent = d.description || "";
    document.getElementById("dlg-img").src = d.image;
    document.getElementById("dlg-img").alt = d.title;
    document.getElementById("dlg-img-link").href = d.image;
    const pdf = document.getElementById("dlg-pdf");
    pdf.hidden = !d.pdf;
    if (d.pdf) pdf.href = d.pdf;
    dlg.showModal();
  }

  document.getElementById("dlg-close").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });

  if (editMode) {
    planEl.classList.add("edit");
    img.addEventListener("click", (e) => {
      const r = img.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width * 100).toFixed(1);
      const y = ((e.clientY - r.top) / r.height * 100).toFixed(1);
      prompt("Coördinaten voor data.js:", `x: ${x}, y: ${y}`);
    });
  }

  window.addEventListener("hashchange", () => show(location.hash.slice(1)));
  show(location.hash.slice(1));
})();
