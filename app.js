// LedgerOps — Wholesale & E-Commerce ERP with Real Cross-Module Side Effects & Multi-Currency

const STORAGE_KEY = "ledgerops_erp_v1";
const RATES = {
  EUR: { symbol: "€", rate: 1 },
  USD: { symbol: "$", rate: 1.08 },
  GBP: { symbol: "£", rate: 0.85 },
  INR: { symbol: "₹", rate: 90.5 },
};

const SEED = () => ({
  inventory: [
    { sku: "ELX-101", name: "USB-C Dock Pro 11-in-1", category: "Electronics", qty: 14, reorder: 20, cost: 34, price: 79 },
    { sku: "ELX-204", name: "Mechanical Keypad 75%", category: "Electronics", qty: 46, reorder: 15, cost: 52, price: 129 },
    { sku: "PKG-310", name: "Recycled Shipping Box (50pk)", category: "Packaging", qty: 8, reorder: 25, cost: 18, price: 39 },
    { sku: "OFF-408", name: "Ergonomic Laptop Stand", category: "Accessories", qty: 62, reorder: 20, cost: 21, price: 54 },
    { sku: "OFF-512", name: "Acoustic Desk Panel Set", category: "Accessories", qty: 11, reorder: 12, cost: 45, price: 110 },
    { sku: "CBL-601", name: "Braided 240W USB-C Cable", category: "Cables", qty: 135, reorder: 40, cost: 6, price: 19 },
  ],
  pos: [
    { id: "PO-2026-081", supplier: "NordicPack Wholesale", sku: "PKG-310", qty: 50, eta: "2027-01-04", status: "Ordered" },
    { id: "PO-2026-082", supplier: "Shenzhen Harbor Tech", sku: "ELX-101", qty: 30, eta: "2027-01-06", status: "Ordered" },
    { id: "PO-2026-083", supplier: "ErgoCraft EU", sku: "OFF-512", qty: 20, eta: "2027-01-10", status: "Draft" },
  ],
  orders: [
    { id: "SO-9041", customer: "Berlin Workspace GmbH", sku: "ELX-204", qty: 12, status: "Fulfilled", date: "2026-12-27" },
    { id: "SO-9042", customer: "Nordic Retail AB", sku: "OFF-408", qty: 18, status: "Pending", date: "2026-12-30" },
    { id: "SO-9043", customer: "Studio Kiosk Munich", sku: "ELX-101", qty: 10, status: "Pending", date: "2026-12-31" },
    { id: "SO-9044", customer: "Crafted Desk Co.", sku: "CBL-601", qty: 40, status: "Fulfilled", date: "2026-12-28" },
  ],
  audit: [
    { text: "SO-9044 fulfilled: -40 CBL-601 → Crafted Desk Co.", ts: "2026-12-28 15:12" },
    { text: "SO-9041 fulfilled: -12 ELX-204 → Berlin Workspace GmbH", ts: "2026-12-27 11:45" },
    { text: "PO-2026-081 ordered: +50 PKG-310 from NordicPack Wholesale", ts: "2026-12-26 09:20" },
  ],
});

let data = load();
let currency = "EUR";
let skuSearch = "";

function load() {
  try { const raw = localStorage.getItem(STORAGE_KEY); return raw ? JSON.parse(raw) : SEED(); }
  catch { return SEED(); }
}
function persist() { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
function nowTs() { return new Date().toISOString().slice(0, 16).replace("T", " "); }
function fmt(eur) {
  const { symbol, rate } = RATES[currency];
  return `${symbol}${Math.round(eur * rate).toLocaleString("en-US")}`;
}
function findSku(sku) { return data.inventory.find((i) => i.sku === sku); }
function toast(msg, isError = false) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = `toast ${isError ? "error" : ""}`;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (el.hidden = true), 3000);
}

function adjustStock(sku, delta, reason) {
  const item = findSku(sku);
  if (!item) return false;
  const next = item.qty + delta;
  if (next < 0) {
    toast(`Insufficient stock for ${sku} (on hand: ${item.qty})`, true);
    return false;
  }
  item.qty = next;
  data.audit.unshift({ text: `${reason}: ${delta > 0 ? "+" : ""}${delta} ${sku} (now ${item.qty})`, ts: nowTs() });
  persist();
  renderAll();
  return true;
}

function advancePo(id) {
  const po = data.pos.find((p) => p.id === id);
  if (!po) return;
  if (po.status === "Draft") {
    po.status = "Ordered";
    data.audit.unshift({ text: `${po.id} sent to ${po.supplier} (${po.qty} × ${po.sku})`, ts: nowTs() });
    persist(); renderAll(); toast(`${po.id} marked Ordered`);
  } else if (po.status === "Ordered") {
    po.status = "Received";
    adjustStock(po.sku, po.qty, `${po.id} received`);
    toast(`${po.id} received — +${po.qty} ${po.sku} added to stock!`);
  }
}

function fulfillOrder(id) {
  const so = data.orders.find((o) => o.id === id);
  if (!so || so.status === "Fulfilled") return;
  const item = findSku(so.sku);
  if (!item) return;
  if (item.qty < so.qty) {
    toast(`Blocked: need ${so.qty} ${so.sku}, only ${item.qty} on hand. Receive a PO first!`, true);
    return;
  }
  so.status = "Fulfilled";
  const rev = item.price * so.qty;
  const cogs = item.cost * so.qty;
  adjustStock(so.sku, -so.qty, `${so.id} fulfilled (${so.customer})`);
  toast(`${so.id} fulfilled — margin ${fmt(rev - cogs)} realized!`);
}

function renderKpis() {
  const invVal = data.inventory.reduce((s, i) => s + i.qty * i.cost, 0);
  const lowCount = data.inventory.filter((i) => i.qty <= i.reorder).length;
  const openPos = data.pos.filter((p) => p.status !== "Received").length;
  const fulfilled = data.orders.filter((o) => o.status === "Fulfilled");
  const rev = fulfilled.reduce((s, o) => s + (findSku(o.sku)?.price || 0) * o.qty, 0);
  const cogs = fulfilled.reduce((s, o) => s + (findSku(o.sku)?.cost || 0) * o.qty, 0);
  const marginPct = rev ? Math.round(((rev - cogs) / rev) * 100) : 0;

  document.getElementById("kpiGrid").innerHTML = [
    { l: "Inventory Value", v: fmt(invVal), s: `${data.inventory.length} active SKUs`, warn: false },
    { l: "Low-Stock Alerts", v: String(lowCount), s: lowCount ? "At or below reorder pt" : "All SKUs healthy", warn: lowCount > 0 },
    { l: "Open POs", v: String(openPos), s: "Awaiting receipt", warn: false },
    { l: "Realized Margin", v: `${marginPct}%`, s: `${fmt(rev - cogs)} on ${fmt(rev)} rev`, warn: false },
  ].map((k) => `<div class="kpi"><div class="kpi-label">${k.l}</div><div class="kpi-val">${k.v}</div><div class="kpi-sub ${k.warn ? "warn" : ""}">${k.s}</div></div>`).join("");
}

function renderOverview() {
  const low = data.inventory.filter((i) => i.qty <= i.reorder);
  document.getElementById("lowStockList").innerHTML = low.length
    ? low.map((i) => `<div class="alert-item"><span><strong>${i.sku}</strong> · ${i.name} (${i.qty} / reorder ${i.reorder})</span><button class="btn btn-ghost btn-xs" data-reorder="${i.sku}">Quick PO +${Math.max(20, i.reorder * 2)}</button></div>`).join("")
    : `<div class="alert-item empty">All SKUs are above reorder thresholds.</div>`;

  document.querySelectorAll("[data-reorder]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sku = btn.dataset.reorder;
      const item = findSku(sku);
      const qty = Math.max(20, item.reorder * 2);
      const id = `PO-2027-${Math.floor(Math.random() * 900) + 100}`;
      data.pos.unshift({ id, supplier: "Preferred Supplier", sku, qty, eta: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10), status: "Ordered" });
      data.audit.unshift({ text: `Quick reorder ${id}: +${qty} ${sku} ordered`, ts: nowTs() });
      persist(); renderAll(); toast(`Created ${id} for +${qty} ${sku}`);
    });
  });

  document.getElementById("recentMovements").innerHTML = data.audit.slice(0, 5).map((a) => `<div class="feed-item">${a.text}<time>${a.ts}</time></div>`).join("");

  const pending = data.orders.filter((o) => o.status === "Pending");
  document.getElementById("overviewSoTable").innerHTML = `<thead><tr><th>Order #</th><th>Customer</th><th>SKU</th><th>Qty</th><th>On Hand</th><th>Revenue</th><th>Action</th></tr></thead><tbody>` +
    (pending.length ? pending.map((o) => {
      const item = findSku(o.sku);
      const can = item && item.qty >= o.qty;
      return `<tr><td><strong>${o.id}</strong></td><td>${o.customer}</td><td>${o.sku}</td><td>${o.qty}</td><td><span class="badge ${can ? "ok" : "out"}">${item ? item.qty : 0}</span></td><td>${fmt((item?.price || 0) * o.qty)}</td><td><button class="btn btn-primary btn-xs" data-fulfill="${o.id}">Fulfill</button></td></tr>`;
    }).join("") : `<tr><td colspan="7" style="color:var(--subtle)">All sales orders are fulfilled.</td></tr>`) + `</tbody>`;

  document.querySelectorAll("[data-fulfill]").forEach((b) => b.addEventListener("click", () => fulfillOrder(b.dataset.fulfill)));
}

function renderInventory() {
  const q = skuSearch.trim().toLowerCase();
  const rows = data.inventory.filter((i) => !q || `${i.sku} ${i.name} ${i.category}`.toLowerCase().includes(q));
  document.getElementById("invBody").innerHTML = rows.map((i) => {
    const st = i.qty === 0 ? ["out", "Out"] : i.qty <= i.reorder ? ["low", "Low"] : ["ok", "Healthy"];
    return `<tr>
      <td style="font-family:var(--font-mono)"><strong>${i.sku}</strong></td>
      <td>${i.name}</td><td>${i.category}</td>
      <td><strong>${i.qty}</strong></td><td>${i.reorder}</td>
      <td>${fmt(i.cost)}</td><td>${fmt(i.price)}</td><td><strong>${fmt(i.qty * i.cost)}</strong></td>
      <td><span class="badge ${st[0]}">${st[1]}</span></td>
      <td><span class="adj-group"><button class="adj-btn" data-adj="-1" data-sku="${i.sku}">-</button><button class="adj-btn" data-adj="5" data-sku="${i.sku}">+</button></span></td>
    </tr>`;
  }).join("");
  document.querySelectorAll(".adj-btn").forEach((b) => b.addEventListener("click", () => adjustStock(b.dataset.sku, Number(b.dataset.adj), "Manual adjustment")));
}

function renderPos() {
  document.getElementById("poBody").innerHTML = data.pos.map((p) => {
    const item = findSku(p.sku);
    const total = (item?.cost || 0) * p.qty;
    const badgeCls = p.status === "Received" ? "ok" : p.status === "Ordered" ? "low" : "neutral";
    const action = p.status === "Draft" ? `<button class="btn btn-ghost btn-xs" data-po="${p.id}">Mark Ordered</button>`
      : p.status === "Ordered" ? `<button class="btn btn-primary btn-xs" data-po="${p.id}">Receive (+${p.qty})</button>` : `<span style="color:var(--subtle)">Stocked</span>`;
    return `<tr><td style="font-family:var(--font-mono)"><strong>${p.id}</strong></td><td>${p.supplier}</td><td>${p.sku}</td><td>${p.qty}</td><td>${fmt(total)}</td><td>${p.eta}</td><td><span class="badge ${badgeCls}">${p.status}</span></td><td>${action}</td></tr>`;
  }).join("");
  document.querySelectorAll("[data-po]").forEach((b) => b.addEventListener("click", () => advancePo(b.dataset.po)));
}

function renderOrders() {
  document.getElementById("soBody").innerHTML = data.orders.map((o) => {
    const item = findSku(o.sku);
    const rev = (item?.price || 0) * o.qty;
    const cogs = (item?.cost || 0) * o.qty;
    const mPct = rev ? Math.round(((rev - cogs) / rev) * 100) : 0;
    const badgeCls = o.status === "Fulfilled" ? "ok" : "low";
    const action = o.status === "Pending" ? `<button class="btn btn-primary btn-xs" data-so="${o.id}">Fulfill</button>` : `<span style="color:var(--subtle)">Shipped</span>`;
    return `<tr><td style="font-family:var(--font-mono)"><strong>${o.id}</strong></td><td>${o.customer}</td><td>${o.sku}</td><td>${o.qty}</td><td>${fmt(rev)}</td><td>${fmt(cogs)}</td><td>${fmt(rev - cogs)} (${mPct}%)</td><td><span class="badge ${badgeCls}">${o.status}</span></td><td>${action}</td></tr>`;
  }).join("");
  document.querySelectorAll("[data-so]").forEach((b) => b.addEventListener("click", () => fulfillOrder(b.dataset.so)));
}

function renderAudit() {
  document.getElementById("auditFeed").innerHTML = data.audit.map((a) => `<div class="feed-item">${a.text}<time>${a.ts}</time></div>`).join("");
}

function populateSkuSelects() {
  const opts = data.inventory.map((i) => `<option value="${i.sku}">${i.sku} — ${i.name} (qty ${i.qty})</option>`).join("");
  document.getElementById("poSkuSel").innerHTML = opts;
  document.getElementById("soSkuSel").innerHTML = opts;
}

function renderAll() {
  populateSkuSelects();
  renderKpis();
  renderOverview();
  renderInventory();
  renderPos();
  renderOrders();
  renderAudit();
}

function exportCsv() {
  const header = "SKU,Product,Category,Qty,ReorderPt,Cost_EUR,SellPrice_EUR,Value_EUR";
  const lines = data.inventory.map((i) => [i.sku, i.name, i.category, i.qty, i.reorder, i.cost, i.price, i.qty * i.cost].map((v) => `"${v}"`).join(","));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([[header, ...lines].join("\n")], { type: "text/csv" }));
  a.download = "ledgerops-inventory.csv";
  a.click();
}

function init() {
  renderAll();
  document.getElementById("sideNav").addEventListener("click", (e) => {
    const btn = e.target.closest(".side-item");
    if (!btn) return;
    document.querySelectorAll(".side-item").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${btn.dataset.view}`));
    document.getElementById("pageTitle").textContent = btn.textContent;
  });

  document.getElementById("currencySel").addEventListener("change", (e) => { currency = e.target.value; renderAll(); });
  document.getElementById("skuSearch").addEventListener("input", (e) => { skuSearch = e.target.value; renderInventory(); });
  document.getElementById("exportBtn").addEventListener("click", exportCsv);
  document.getElementById("resetBtn").addEventListener("click", () => { data = SEED(); persist(); renderAll(); toast("Demo ERP data reset"); });
  document.getElementById("themeBtn").addEventListener("click", () => {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    if (dark) { document.documentElement.removeAttribute("data-theme"); document.getElementById("themeBtn").textContent = "Dark"; }
    else { document.documentElement.setAttribute("data-theme", "dark"); document.getElementById("themeBtn").textContent = "Light"; }
  });

  document.getElementById("newPoBtn").addEventListener("click", () => {
    document.querySelector("#poForm [name=eta]").value = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    document.getElementById("poModal").hidden = false;
  });
  document.getElementById("newSoBtn").addEventListener("click", () => (document.getElementById("soModal").hidden = false));
  document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => (document.getElementById(b.dataset.close).hidden = true)));

  document.getElementById("poForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const id = `PO-2027-${Math.floor(Math.random() * 900) + 100}`;
    data.pos.unshift({ id, supplier: fd.get("supplier"), sku: fd.get("sku"), qty: Number(fd.get("qty")), eta: fd.get("eta"), status: "Draft" });
    data.audit.unshift({ text: `${id} created (Draft): ${fd.get("qty")} × ${fd.get("sku")}`, ts: nowTs() });
    persist(); document.getElementById("poModal").hidden = true; renderAll(); toast(`${id} created`);
  });

  document.getElementById("soForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const id = `SO-${Math.floor(Math.random() * 9000) + 1000}`;
    data.orders.unshift({ id, customer: fd.get("customer"), sku: fd.get("sku"), qty: Number(fd.get("qty")), status: "Pending", date: new Date().toISOString().slice(0, 10) });
    data.audit.unshift({ text: `${id} created (Pending): ${fd.get("qty")} × ${fd.get("sku")} for ${fd.get("customer")}`, ts: nowTs() });
    persist(); document.getElementById("soModal").hidden = true; renderAll(); toast(`${id} created`);
  });
}

document.addEventListener("DOMContentLoaded", init);
