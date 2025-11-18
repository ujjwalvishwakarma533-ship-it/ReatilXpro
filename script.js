// script.js
// ============================================
// RETAILX FRONTEND (with multi-line Payments Trend)
// - Chart.js v4 for responsive, smooth charts (dynamic data)
// - LocalStorage persistence for products, customers, sales, targets
// - Barcode detection (native) with fallback UX
// - WhatsApp integration (wa.me) and demo SMS
// - Payments Trend: multi-line (Cash, Card, Online, Pending) with legend toggle
// ============================================

/* == STORAGE KEYS == */
const LS = {
  user: 'retailx_user',
  products: 'retailx_products',
  sales: 'retailx_sales',
  customers: 'retailx_customers',
  targets: 'retailx_targets'
};

/* == DOM HELPERS == */
const $ = id => document.getElementById(id);
const qa = sel => Array.from(document.querySelectorAll(sel));
const money = v => Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const loadJson = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};
const saveJson = (key, value) => localStorage.setItem(key, JSON.stringify(value));

/* == Data loaders/savers == */
// Load products from backend API
const loadProducts = async () => {
  try {
    const userId = getUserId();
    if (!userId) return [];
    const products = await ProductsAPI.getAll();
    // Map backend fields to frontend format
    return products.map(p => ({
      id: p.id,
      name: p.name,
      barcode: p.barcode || '',
      category: p.category || '',
      price: p.price,
      cost: p.cost || 0,
      gst: p.gst,
      qty: p.qty
    }));
  } catch (error) {
    console.error('Failed to load products:', error);
    return [];
  }
};

// Save products to backend API
const saveProducts = async (products) => {
  try {
    const userId = getUserId();
    if (!userId) throw new Error('User not logged in');
    
    // Get current products from backend
    const currentProducts = await ProductsAPI.getAll();
    const currentIds = new Set(currentProducts.map(p => p.id));
    const newIds = new Set(products.map(p => p.id).filter(id => id));
    
    // Delete products that are no longer in the list
    for (const currentProduct of currentProducts) {
      if (!newIds.has(currentProduct.id)) {
        await ProductsAPI.delete(currentProduct.id);
      }
    }
    
    // Create or update products
    for (const product of products) {
      if (product.id && currentIds.has(product.id)) {
        // Update existing product
        await ProductsAPI.update({
          id: product.id,
          name: product.name,
          barcode: product.barcode || '',
          category: product.category || '',
          price: product.price,
          cost: product.cost || 0,
          gst: product.gst,
          qty: product.qty
        });
      } else {
        // Create new product
        await ProductsAPI.create({
          name: product.name,
          barcode: product.barcode || '',
          category: product.category || '',
          price: product.price,
          cost: product.cost || 0,
          gst: product.gst,
          qty: product.qty
        });
      }
    }
    
    // Reload and render
    await loadAndRenderProducts();
  } catch (error) {
    console.error('Failed to save products:', error);
    alert('Failed to save products: ' + (error.message || 'Please try again.'));
  }
};

// Load sales from backend API
const loadSales = async () => {
  try {
    const userId = getUserId();
    if (!userId) return [];
    const sales = await SalesAPI.getAll();
    // Map backend fields to frontend format
    return sales.map(s => ({
      id: s.id,
      date: s.date,
      items: s.items || [],
      subtotal: s.subtotal,
      tax: s.tax,
      total: s.total,
      paymentMethod: s.paymentMethod,
      customerId: s.customerId,
      customerName: s.customerName,
      customerPhone: s.customerPhone,
      paid: s.paid
    }));
  } catch (error) {
    console.error('Failed to load sales:', error);
    return [];
  }
};

// Save sales to backend API
const saveSales = async (sales) => {
  // Sales are created individually via checkout, so this is mainly for syncing
  // For now, we'll just reload from backend
  await loadAndRenderSales();
};

// Load customers from backend API
const loadCustomers = async () => {
  try {
    const userId = getUserId();
    if (!userId) return [];
    return await CustomersAPI.getAll();
  } catch (error) {
    console.error('Failed to load customers:', error);
    return [];
  }
};

// Legacy function for backward compatibility (now uses API)
const saveCustomers = async (arr) => {
  // This function is kept for compatibility but customers are now managed via API
  await loadAndRenderCustomers();
};

// Load and render customers from backend
async function loadAndRenderCustomers() {
  const customers = await loadCustomers();
  renderCustomerSelects(customers);
  await renderCustomers(customers);
}

// Load and render products from backend
async function loadAndRenderProducts() {
  const products = await loadProducts();
  renderProducts(products);
  renderSelects();
}

// Load and render sales from backend
async function loadAndRenderSales() {
  const sales = await loadSales();
  renderPayments();
  renderAnalytics();
}

// Load targets from backend API
const loadTargets = async () => {
  try {
    const userId = getUserId();
    if (!userId) return { daily: 0, weekly: 0, monthly: 0 };
    const targets = await TargetsAPI.get();
    return {
      daily: targets.daily || 0,
      weekly: targets.weekly || 0,
      monthly: targets.monthly || 0
    };
  } catch (error) {
    console.error('Failed to load targets:', error);
    return { daily: 0, weekly: 0, monthly: 0 };
  }
};

// Save targets to backend API
const saveTargets = async (targets) => {
  try {
    const userId = getUserId();
    if (!userId) throw new Error('User not logged in');
    await TargetsAPI.update(targets);
    await renderTargetProgress();
  } catch (error) {
    console.error('Failed to save targets:', error);
    alert('Failed to save targets: ' + (error.message || 'Please try again.'));
  }
};

/* == App state == */
let CART = [];
let chartPeriod = 7;
let revenueChart = null;
let paymentsLineChart = null;
let categoryChart = null;

/* Theme colors (matches your CSS variables) */
const THEME_COLORS = {
  accent: '#10b981', // green
  teal: '#06b6d4',   // cyan/teal
  muted: '#9ca3af',
  danger: '#ef4444',
  warning: '#f59e0b',
  violet: '#8b5cf6'
};

/* == Dynamically load Chart.js v4 == */
async function loadChartJs() {
  if (window.Chart) return;
  const url = 'https://cdn.jsdelivr.net/npm/chart.js@4.3.0/dist/chart.umd.min.js';
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Chart.js failed to load'));
    document.head.appendChild(s);
  });
}

/* == DOMContentLoaded == */
document.addEventListener('DOMContentLoaded', () => {
  attachEventListeners();
  if (localStorage.getItem(LS.user)) showApp();
  else {
    $('loginPage').classList.remove('hidden');
    $('appContainer').classList.add('hidden');
  }
});

/* == Login / Session == */
$('loginBtn').addEventListener('click', async () => {
  const username = $('loginUsername').value.trim();
  const password = $('loginPassword').value;
  if (!username || !password) {
    alert('Enter both username/email and password');
    return;
  }
  
  // Disable button during request
  const loginBtn = $('loginBtn');
  loginBtn.disabled = true;
  loginBtn.textContent = 'Logging in...';
  
  try {
    // Call the backend API to login
    const userData = await AuthAPI.login({
      username: username,  // Can be email or username
      password: password
    });
    
    // Clear all old data from localStorage (except user)
    localStorage.removeItem(LS.products);
    localStorage.removeItem(LS.sales);
    localStorage.removeItem(LS.customers);
    localStorage.removeItem(LS.targets);
    
    // Save user data to localStorage
    saveJson(LS.user, {
      id: userData.id,
      name: userData.name,
      username: userData.email,
      email: userData.email,
      shop_name: userData.shop_name,
      pincode: userData.pincode
    });
    
    // Clear login form
    $('loginUsername').value = '';
    $('loginPassword').value = '';
    
    // Show the app and load fresh data from backend
    showApp();
  } catch (error) {
    console.error('Login error:', error);
    alert('Login failed: ' + (error.message || 'Invalid credentials. Please try again.'));
  } finally {
    // Re-enable button
    loginBtn.disabled = false;
    loginBtn.textContent = 'Login';
  }
});

const createAccountBtn = $('createAccountBtn');
if (createAccountBtn) {
  createAccountBtn.addEventListener('click', async () => {
    const name = $('accountName').value.trim();
    const email = $('accountEmail').value.trim();
    const password = $('accountPassword').value;
    const address = $('accountAddress').value.trim();
    const shop = $('accountShop').value.trim();
    const pincode = $('accountPincode').value.trim();
    if (!name || !email || !password || !address || !shop || !pincode) {
      alert('Fill in all account fields');
      return;
    }
    if (!email.includes('@') || !email.includes('.')) {
      alert('Enter a valid email address');
      return;
    }
    if (password.length < 6) {
      alert('Password must be at least 6 characters');
      return;
    }
    if (pincode.length !== 6 || isNaN(pincode)) {
      alert('Enter a valid 6-digit pincode');
      return;
    }
    
    // Disable button during request
    createAccountBtn.disabled = true;
    createAccountBtn.textContent = 'Creating Account...';
    
    try {
      // Call the backend API to register the user
      const userData = await AuthAPI.register({
        name,
        email,
        password,
        address,
        shop_name: shop,  // Map shop to shop_name as expected by backend
        pincode
      });
      
      alert('Account created successfully! Please login with your email and password to access your account.');
      
      // Clear form
      $('accountName').value = '';
      $('accountEmail').value = '';
      $('accountPassword').value = '';
      $('accountAddress').value = '';
      $('accountShop').value = '';
      $('accountPincode').value = '';
      
      // Focus on login fields
      $('loginUsername').value = email;
      $('loginPassword').focus();
    } catch (error) {
      console.error('Registration error:', error);
      alert('Registration failed: ' + (error.message || 'Please check your connection and try again.'));
    } finally {
      // Re-enable button
      createAccountBtn.disabled = false;
      createAccountBtn.textContent = 'Create Account';
    }
  });
}

function showApp() {
  $('loginPage').classList.add('hidden');
  $('appContainer').classList.remove('hidden');
  const user = JSON.parse(localStorage.getItem(LS.user) || '{}');
  if ($('userName')) $('userName').innerText = user.name || 'User';
  if ($('userAvatar')) $('userAvatar').innerText = (user.name || 'U')[0].toUpperCase();
  updateDateTime();
  setInterval(updateDateTime, 60000);
  init();
}

function updateDateTime() {
  if ($('currentDate')) $('currentDate').innerText = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

$('logoutBtn').addEventListener('click', () => {
  if (confirm('Logout?')) {
    localStorage.removeItem(LS.user);
    location.reload();
  }
});

/* == Navigation == */
qa('.nav-item').forEach(item => item.addEventListener('click', navClick));
function navClick(e) {
  const item = e.currentTarget;
  const page = item.dataset.page;
  qa('.nav-item').forEach(i => i.classList.remove('active'));
  item.classList.add('active');
  qa('.page').forEach(p => p.classList.remove('active'));
  const pageEl = document.getElementById(page + 'Page');
  if (pageEl) pageEl.classList.add('active');

  const titles = {
    billing: 'Billing', analytics: 'Analytics', customers: 'Customers',
    payments: 'Payments', products: 'Inventory', online: 'Go to Online', taxreport: 'Tax Report'
  };
  if ($('pageTitle')) $('pageTitle').innerText = titles[page] || 'Dashboard';

  if (page === 'analytics') renderAnalytics();
  if (page === 'customers') loadAndRenderCustomers();
  if (page === 'payments') renderPayments();
  if (page === 'products') loadAndRenderProducts();
  if (page === 'online') renderOnlinePage();
  if (page === 'taxreport') renderTaxReport();
}

/* == Barcode Scanner (native BarcodeDetector + fallback UX) == */
let stream = null;
let scanning = false;
let barcodeDetector = null;
async function initBarcodeDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const formats = BarcodeDetector.getSupportedFormats ? BarcodeDetector.getSupportedFormats() : ['qr_code', 'ean_13', 'ean_8', 'code_128'];
      barcodeDetector = new BarcodeDetector({ formats });
    } catch { barcodeDetector = null; }
  } else barcodeDetector = null;
}

$('scanBarcode').addEventListener('click', async () => {
  await initBarcodeDetector();
  const modal = $('barcodeModal');
  modal.classList.add('active');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
    if ($('video')) $('video').srcObject = stream;
    scanning = true;
    if ($('scanResult')) $('scanResult').innerText = 'Looking for barcode...';
    runScannerLoop();
  } catch (err) {
    console.warn(err);
    alert('Camera access denied or not available. You can still enter barcode manually.');
    if ($('scanResult')) $('scanResult').innerText = 'Camera not available. Type barcode manually.';
  }
});

$('closeModal').addEventListener('click', () => {
  stopCamera();
  scanning = false;
  $('barcodeModal').classList.remove('active');
  if ($('scanResult')) $('scanResult').innerText = '';
});

function stopCamera() {
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  if ($('video')) $('video').srcObject = null;
}

async function runScannerLoop() {
  const video = $('video');
  const canvas = $('canvas');
  const ctx = canvas.getContext('2d');
  if (!scanning) return;
  if (video.readyState >= 2) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    if (barcodeDetector) {
      try {
        const results = await barcodeDetector.detect(canvas);
        if (results && results.length) {
          const code = results[0].rawValue || results[0].rawData || '';
          if (code) { onBarcodeDetected(code); return; }
        }
      } catch (err) { console.warn('BarcodeDetector error', err); }
    } else {
      if ($('scanResult')) $('scanResult').innerText = 'No native detector available. Use snapshot or type barcode.';
    }
  }
  setTimeout(() => { if (scanning) runScannerLoop(); }, 200);
}

function onBarcodeDetected(code) {
  stopCamera();
  scanning = false;
  $('barcodeModal').classList.remove('active');
  $('barcodeInput').value = code;
  const evt = new KeyboardEvent('keypress', { key: 'Enter' });
  $('barcodeInput').dispatchEvent(evt);
}

/* Manual barcode Enter */
$('barcodeInput').addEventListener('keypress', async (e) => {
  if (e.key === 'Enter') {
    const barcode = e.target.value.trim();
    if (!barcode) return;
    const products = await loadProducts();
    const product = products.find(p => p.barcode === barcode || p.name.toLowerCase() === barcode.toLowerCase());
    if (product) {
      // Use product ID instead of index
      const productId = product.id || products.indexOf(product);
      if ($('cart_product')) $('cart_product').value = productId;
      if ($('cart_qty')) $('cart_qty').value = 1;
      $('barcodeInput').value = '';
      if ($('addToCart')) $('addToCart').click();
      const old = $('barcodeInput').style.borderColor;
      $('barcodeInput').style.borderColor = 'var(--accent)';
      setTimeout(() => $('barcodeInput').style.borderColor = old, 900);
    } else {
      alert('Product not found! Barcode: ' + barcode);
      const old = $('barcodeInput').style.borderColor;
      $('barcodeInput').style.borderColor = 'var(--danger)';
      setTimeout(() => $('barcodeInput').style.borderColor = old, 900);
    }
  }
});

/* == Cart & Billing == */
async function renderSelects() {
  const products = await loadProducts();
  const selects = ['cart_product', 'recv_product'];
  selects.forEach(id => {
    const sel = $(id);
    if (!sel) return;
    sel.innerHTML = '<option value="">Select product</option>';
    products.forEach((p, i) => {
      const productId = p.id || i;
      sel.innerHTML += `<option value="${productId}" data-index="${i}">${p.name} (₹${money(p.price)}) - ${p.qty} in stock</option>`;
    });
  });
  // Load customers from backend for selects
  try {
    const customers = await loadCustomers();
    renderCustomerSelects(customers);
  } catch (err) {
    console.error('Failed to load customers for selects:', err);
    renderCustomerSelects(); // Fallback
  }
}

function renderCart() {
  const list = $('cartList');
  if (!list) return;
  if (CART.length === 0) {
    list.innerHTML = '<div class="muted" style="text-align:center;padding:40px">Cart is empty</div>';
    if ($('cartSubtotal')) $('cartSubtotal').innerText = '₹0.00';
    if ($('cartTax')) $('cartTax').innerText = '₹0.00';
    if ($('cartTotal')) $('cartTotal').innerText = '₹0.00';
    return;
  }
  let subtotal = 0, tax = 0, html = '';
  CART.forEach((item, i) => {
    const itemSubtotal = item.price * item.qty;
    const itemTax = itemSubtotal * (item.gst / 100);
    const itemTotal = itemSubtotal + itemTax;
    subtotal += itemSubtotal;
    tax += itemTax;
    html += `<div class="cart-item">
      <div style="flex:1">
        <strong>${item.name}</strong>
        <div class="muted">₹${money(item.price)} × ${item.qty} = ₹${money(itemTotal)}</div>
      </div>
      <div class="cart-actions">
        <button class="small" onclick="changeQty(${i}, 1)">+</button>
        <button class="small" onclick="changeQty(${i}, -1)">-</button>
        <button class="small danger" onclick="removeFromCart(${i})">×</button>
      </div>
    </div>`;
  });
  list.innerHTML = html;
  if ($('cartSubtotal')) $('cartSubtotal').innerText = '₹' + money(subtotal);
  if ($('cartTax')) $('cartTax').innerText = '₹' + money(tax);
  if ($('cartTotal')) $('cartTotal').innerText = '₹' + money(subtotal + tax);
}

window.changeQty = function(i, delta) {
  CART[i].qty += delta;
  if (CART[i].qty <= 0) CART.splice(i, 1);
  renderCart();
};

window.removeFromCart = function(i) {
  CART.splice(i, 1);
  renderCart();
};

$('addToCart').addEventListener('click', async () => {
  const productId = parseInt($('cart_product').value);
  const qty = parseInt($('cart_qty').value) || 1;
  if (!productId || isNaN(productId)) { alert('Select a product'); return; }
  
  const products = await loadProducts();
  // Find product by ID (from database) or by index (fallback)
  const p = products.find(prod => prod.id == productId) || products[productId];
  if (!p) { alert('Invalid product'); return; }
  if (p.qty < qty) {
    if (!confirm(`Only ${p.qty} units in stock. Add anyway?`)) return;
  }
  const existing = CART.find(c => (c.id && p.id && c.id == p.id) || c.name === p.name);
  if (existing) existing.qty += qty;
  else CART.push({ ...p, qty });
  renderCart();
});

$('clearCart').addEventListener('click', () => { CART = []; renderCart(); });

$('paymentMethod').addEventListener('change', (e) => {
  if (e.target.value === 'pending') $('customerSelectDiv').classList.remove('hidden');
  else $('customerSelectDiv').classList.add('hidden');
});

$('checkout').addEventListener('click', async () => {
  if (CART.length === 0) { alert('Cart is empty'); return; }
  const customerName = $('billingCustomerName').value.trim();
  const customerPhone = $('billingCustomerPhone').value.trim();
  if (!customerName || !customerPhone) {
    alert('Enter customer name and phone number');
    return;
  }
  const paymentMethod = $('paymentMethod').value;
  let customerId = null;
  if (paymentMethod === 'pending') {
    customerId = $('customerSelect').value;
    if (!customerId) { alert('Select customer for credit'); return; }
  }
  
  // Disable button during request
  const checkoutBtn = $('checkout');
  checkoutBtn.disabled = true;
  checkoutBtn.textContent = 'Processing...';
  
  try {
    let subtotal = 0, tax = 0;
    CART.forEach(item => {
      const itemSub = item.price * item.qty;
      subtotal += itemSub;
      tax += itemSub * (item.gst / 100);
    });
    
    // Prepare sale data for backend
    const saleData = {
      items: CART.map(c => ({
        name: c.name,
        barcode: c.barcode || null,
        category: c.category || null,
        price: c.price,
        qty: c.qty,
        gst: c.gst || 0
      })),
      paymentMethod,
      customerId: customerId ? parseInt(customerId) : null,
      customerName,
      customerPhone
    };
    
    // Save sale to backend
    const result = await SalesAPI.create(saleData);
    
    // Update product quantities in backend
    const products = await loadProducts();
    for (const cartItem of CART) {
      const product = products.find(p => (p.id && cartItem.id && p.id == cartItem.id) || 
                                        p.name === cartItem.name || 
                                        (p.barcode && cartItem.barcode && p.barcode === cartItem.barcode));
      if (product && product.id) {
        const newQty = Math.max(0, product.qty - cartItem.qty);
        await ProductsAPI.update({
          id: product.id,
          name: product.name,
          barcode: product.barcode || null,
          category: product.category || null,
          price: product.price,
          cost: product.cost || 0,
          gst: product.gst,
          qty: newQty
        });
      }
    }
    
    alert(`Invoice ${result.invoice_id} created!\nTotal: ₹${money(subtotal + tax)}\nPayment: ${paymentMethod.toUpperCase()}`);
    CART = [];
    renderCart();
    await loadAndRenderProducts();
    await loadAndRenderSales();
    $('billingCustomerName').value = '';
    $('billingCustomerPhone').value = '';
  } catch (error) {
    console.error('Checkout error:', error);
    console.error('Error details:', error.message, error.stack);
    // Show more detailed error message
    const errorMsg = error.message || 'Please try again.';
    alert('Failed to create invoice: ' + errorMsg + '\n\nCheck browser console (F12) for more details.');
  } finally {
    checkoutBtn.disabled = false;
    checkoutBtn.textContent = 'Checkout';
  }
});

/* Download invoice as simple text (keeps earlier behavior) */
$('downloadPDF').addEventListener('click', () => {
  if (CART.length === 0) { alert('Cart is empty'); return; }
  let subtotal = 0, tax = 0;
  CART.forEach(item => {
    const itemSub = item.price * item.qty;
    subtotal += itemSub;
    tax += itemSub * (item.gst / 100);
  });
  const user = JSON.parse(localStorage.getItem(LS.user) || '{}');
  const date = new Date().toLocaleString('en-IN');
  const customerName = $('billingCustomerName').value.trim() || 'N/A';
  const customerPhone = $('billingCustomerPhone').value.trim() || 'N/A';
  let pdfContent = `INVOICE\n\nDate: ${date}\nCashier: ${user.name || 'RetailX User'}\nCustomer: ${customerName}\nPhone: ${customerPhone}\n\n`;
  pdfContent += `${'='.repeat(50)}\nItem${' '.repeat(20)}Qty${' '.repeat(5)}Price${' '.repeat(5)}Total\n`;
  pdfContent += `${'-'.repeat(50)}\n`;
  CART.forEach(item => {
    const total = item.price * item.qty;
    const name = item.name.padEnd(20).substring(0, 20);
    const qty = String(item.qty).padEnd(8);
    const price = ('₹' + money(item.price)).padEnd(10);
    const totalStr = '₹' + money(total);
    pdfContent += `${name}${qty}${price}${totalStr}\n`;
  });
  pdfContent += `${'-'.repeat(50)}\n${'Subtotal:'.padEnd(40)}₹${money(subtotal)}\n${'Tax:'.padEnd(40)}₹${money(tax)}\n`;
  pdfContent += `${'='.repeat(50)}\n${'TOTAL:'.padEnd(40)}₹${money(subtotal + tax)}\n${'='.repeat(50)}\n\nThank you for your business!\n`;
  const blob = new Blob([pdfContent], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `invoice_${Date.now()}.txt`;
  a.click();
  URL.revokeObjectURL(url);
});

/* == Targets == */
$('setTargetBtn').addEventListener('click', async () => {
  const targets = await loadTargets();
  const daily = prompt('Enter Daily Target (₹):', targets.daily);
  const weekly = prompt('Enter Weekly Target (₹):', targets.weekly);
  const monthly = prompt('Enter Monthly Target (₹):', targets.monthly);
  if (daily && weekly && monthly) {
    await saveTargets({ daily: parseFloat(daily) || 0, weekly: parseFloat(weekly) || 0, monthly: parseFloat(monthly) || 0 });
  }
});

async function renderTargetProgress() {
  const sales = await loadSales();
  const targets = await loadTargets();
  const today = new Date().toISOString().slice(0, 10);
  const todaySales = sales.filter(s => s.date.slice(0, 10) === today);
  const dailyTotal = todaySales.reduce((sum, s) => sum + s.total, 0);

  const now = new Date();
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  startOfWeek.setHours(0,0,0,0);
  const weekSales = sales.filter(s => new Date(s.date) >= startOfWeek);
  const weeklyTotal = weekSales.reduce((sum, s) => sum + s.total, 0);

  const thisMonth = new Date().toISOString().slice(0,7);
  const monthSales = sales.filter(s => s.date.slice(0,7) === thisMonth);
  const monthlyTotal = monthSales.reduce((sum, s) => sum + s.total, 0);

  if ($('daily_sales')) $('daily_sales').innerText = '₹' + money(dailyTotal);
  if ($('daily_target')) $('daily_target').innerText = '₹' + money(targets.daily);
  const dailyPercent = targets.daily > 0 ? Math.min(100, (dailyTotal / targets.daily * 100)).toFixed(0) : 0;
  const dailyProgress = $('daily_progress');
  if (dailyProgress) {
    dailyProgress.style.width = dailyPercent + '%';
    dailyProgress.innerText = dailyPercent + '%';
    dailyProgress.className = 'progress-fill';
    if (dailyPercent < 50) dailyProgress.classList.add('danger');
    else if (dailyPercent < 80) dailyProgress.classList.add('warning');
  }

  if ($('weekly_sales')) $('weekly_sales').innerText = '₹' + money(weeklyTotal);
  if ($('weekly_target')) $('weekly_target').innerText = '₹' + money(targets.weekly);
  const weeklyPercent = targets.weekly > 0 ? Math.min(100, (weeklyTotal / targets.weekly * 100)).toFixed(0) : 0;
  const weeklyProgress = $('weekly_progress');
  if (weeklyProgress) {
    weeklyProgress.style.width = weeklyPercent + '%';
    weeklyProgress.innerText = weeklyPercent + '%';
    weeklyProgress.className = 'progress-fill';
    if (weeklyPercent < 50) weeklyProgress.classList.add('danger');
    else if (weeklyPercent < 80) weeklyProgress.classList.add('warning');
  }

  if ($('monthly_sales')) $('monthly_sales').innerText = '₹' + money(monthlyTotal);
  if ($('monthly_target')) $('monthly_target').innerText = '₹' + money(targets.monthly);
  const monthlyPercent = targets.monthly > 0 ? Math.min(100, (monthlyTotal / targets.monthly * 100)).toFixed(0) : 0;
  const monthlyProgress = $('monthly_progress');
  if (monthlyProgress) {
    monthlyProgress.style.width = monthlyPercent + '%';
    monthlyProgress.innerText = monthlyPercent + '%';
    monthlyProgress.className = 'progress-fill';
    if (monthlyPercent < 50) monthlyProgress.classList.add('danger');
    else if (monthlyPercent < 80) monthlyProgress.classList.add('warning');
  }
}

/* == Analytics & Charts (dynamic data) == */
qa('.chart-tab').forEach(tab => tab.addEventListener('click', (e) => {
  qa('.chart-tab').forEach(t => t.classList.remove('active'));
  e.currentTarget.classList.add('active');
  chartPeriod = parseInt(e.currentTarget.dataset.period, 10) || 7;
  renderChart();
}));

async function renderAnalytics() {
  try { await loadChartJs(); } catch (err) { console.warn('Chart.js load failed', err); }
  await renderTargetProgress();

  const sales = await loadSales();
  const products = await loadProducts();

  // Stats
  const today = new Date().toISOString().slice(0, 10);
  const todaySales = sales.filter(s => s.date.slice(0, 10) === today);
  const todayTotal = todaySales.reduce((sum, s) => sum + s.total, 0);
  const thisMonth = new Date().toISOString().slice(0,7);
  const monthSales = sales.filter(s => s.date.slice(0,7) === thisMonth);
  const monthTotal = monthSales.reduce((sum, s) => sum + s.total, 0);
  const totalRevenue = sales.reduce((sum, s) => sum + s.total, 0);

  // Profit
  let totalProfit = 0;
  sales.forEach(s => s.items.forEach(item => {
    const product = products.find(p => p.name === item.name);
    if (product && product.cost) totalProfit += (item.price - product.cost) * item.qty;
  }));

  if ($('stat_today')) $('stat_today').innerText = '₹' + money(todayTotal);
  if ($('stat_month')) $('stat_month').innerText = '₹' + money(monthTotal);
  if ($('stat_total')) $('stat_total').innerText = '₹' + money(totalRevenue);
  if ($('stat_products')) $('stat_products').innerText = products.length;
  if ($('stat_profit')) $('stat_profit').innerText = '₹' + money(totalProfit);
  const profitMargin = totalRevenue > 0 ? (totalProfit / totalRevenue * 100).toFixed(1) : 0;
  if ($('stat_profit_margin')) $('stat_profit_margin').innerText = profitMargin + '% margin';

  if ($('metric_avg_order')) $('metric_avg_order').innerText = '₹' + money(sales.length > 0 ? totalRevenue / sales.length : 0);
  if ($('metric_transactions')) $('metric_transactions').innerText = sales.length;
  if ($('metric_margin')) $('metric_margin').innerText = profitMargin + '%';
  let totalItems = 0;
  sales.forEach(s => s.items.forEach(i => totalItems += i.qty));
  if ($('metric_items_sold')) $('metric_items_sold').innerText = totalItems;

  // Top products
  const productSales = {};
  sales.forEach(s => s.items.forEach(item => {
    if (!productSales[item.name]) productSales[item.name] = { qty: 0, revenue: 0 };
    productSales[item.name].qty += item.qty;
    productSales[item.name].revenue += item.price * item.qty;
  }));
  const sorted = Object.entries(productSales).sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 5);
  let topHTML = '';
  sorted.forEach(([name, data]) => {
    topHTML += `<div class="metric-row">
      <span class="metric-label">${name}</span>
      <span class="metric-value">₹${money(data.revenue)} (${data.qty} sold)</span>
    </div>`;
  });
  if ($('topProducts')) $('topProducts').innerHTML = topHTML || '<div class="muted">No sales yet</div>';

  // Recent transactions
  const recent = sales.slice(-10).reverse();
  let tableHTML = '<thead><tr><th>Invoice</th><th>Date</th><th>Items</th><th>Total</th><th>Payment</th></tr></thead><tbody>';
  recent.forEach(s => {
    const date = new Date(s.date).toLocaleDateString('en-IN') + ' ' + new Date(s.date).toLocaleTimeString('en-IN', {hour: '2-digit', minute: '2-digit'});
    tableHTML += `<tr>
      <td>${s.id}</td>
      <td>${date}</td>
      <td>${s.items.length} items</td>
      <td>₹${money(s.total)}</td>
      <td><span class="payment-tag tag-${s.paymentMethod}">${s.paymentMethod}</span></td>
    </tr>`;
  });
  tableHTML += '</tbody>';
  if ($('recentTransactions')) $('recentTransactions').innerHTML = tableHTML;

  // Category progress bars (quick view)
  const categories = {};
  sales.forEach(s => s.items.forEach(item => {
    const cat = item.category || 'Other';
    categories[cat] = (categories[cat] || 0) + (item.price * item.qty);
  }));
  let catHTML = '';
  Object.entries(categories).sort((a,b)=>b[1]-a[1]).forEach(([cat, amt]) => {
    const percent = totalRevenue > 0 ? (amt / totalRevenue * 100).toFixed(1) : 0;
    catHTML += `<div style="margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;margin-bottom:4px">
        <span>${cat}</span>
        <span style="font-weight:600">₹${money(amt)} (${percent}%)</span>
      </div>
      <div class="progress-bar"><div class="progress-fill" style="width:${percent}%"></div></div>
    </div>`;
  });
  if ($('categoryChart')) $('categoryChart').innerHTML = catHTML || '<div class="muted">No data</div>';

  // Render charts (revenue + payments + pie)
  await renderChart();
  renderTargetProgress();
}

/* == Render revenue line chart and payments multi-line chart (responsive, smooth) == */
async function renderChart() {
  // prepare day labels and values for chartPeriod
  const sales = await loadSales();
  const days = chartPeriod;
  const data = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    const dateStr = date.toISOString().slice(0,10);
    const daySales = sales.filter(s => s.date.slice(0,10) === dateStr);
    const total = daySales.reduce((sum, s) => sum + s.total, 0);
    data.push({ date: dateStr, value: total, label: date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) });
  }

  try { await loadChartJs(); } catch (err) { console.warn('Chart.js failed to load', err); }

  if (window.Chart) {
    // Revenue chart (single line)
    const revCtx = ensureCanvasIn('mainChart', 'revenueCanvas');
    if (!revCtx) return;
    const revLabels = data.map(d => d.label);
    const revValues = data.map(d => d.value);
    if (revenueChart) revenueChart.destroy();

    // create gradient for revenue
    const ctxRev = revCtx.getContext('2d');
    const gradientRev = ctxRev.createLinearGradient(0, 0, 0, revCtx.height || 300);
    gradientRev.addColorStop(0, 'rgba(16,185,129,0.18)');
    gradientRev.addColorStop(1, 'rgba(6,182,212,0.04)');

    revenueChart = new Chart(ctxRev, {
      type: 'line',
      data: {
        labels: revLabels,
        datasets: [{
          label: 'Revenue',
          data: revValues,
          fill: true,
          backgroundColor: gradientRev,
          borderColor: THEME_COLORS.accent,
          tension: 0.38,
          pointRadius: 3,
          pointHoverRadius: 6,
          borderWidth: 2.5,
          pointBackgroundColor: THEME_COLORS.accent
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: ctx => `₹${money(ctx.parsed.y)}` } }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: THEME_COLORS.muted } },
          y: { ticks: { callback: v => '₹' + money(v), color: THEME_COLORS.muted }, grid: { color: 'rgba(255,255,255,0.04)' } }
        }
      }
    });

    // Payments multi-line chart (cash, card, online, pending)
    await renderPaymentsMultiLineChart(data);

    // Category pie chart
    await renderCategoryPieChart();

    // responsive
    setTimeout(() => { revenueChart && revenueChart.resize(); paymentsLineChart && paymentsLineChart.resize(); categoryChart && categoryChart.resize && categoryChart.resize(); }, 200);
    window.addEventListener('resize', () => { revenueChart && revenueChart.resize(); paymentsLineChart && paymentsLineChart.resize(); });
    return;
  }

  // Fallback: if Chart.js not available, render simple SVG revenue (keeps basic)
  const chart = $('mainChart');
  const maxVal = Math.max(...data.map(d => d.value), 1000);
  const width = chart.offsetWidth || 800;
  const height = 400;
  const padding = {top:20, right:20, bottom:40, left:60};
  let svg = `<svg width="${width}" height="${height}" style="overflow:visible">`;
  for (let i=0;i<=5;i++){
    const y = padding.top + (height - padding.top - padding.bottom) * i /5;
    svg += `<line x1="${padding.left}" y1="${y}" x2="${width-padding.right}" y2="${y}" class="chart-grid-line"/>`;
    svg += `<text x="${padding.left-10}" y="${y+4}" class="chart-label" text-anchor="end">₹${money(maxVal*(5-i)/5)}</text>`;
  }
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  let areaPath = `M ${padding.left} ${height - padding.bottom} `;
  data.forEach((d,i)=>{
    const x = padding.left + (chartWidth * i / (data.length-1 || 1));
    const y = padding.top + chartHeight - (d.value / maxVal * chartHeight);
    areaPath += `L ${x} ${y} `;
  });
  areaPath += `L ${width - padding.right} ${height - padding.bottom} Z`;
  svg += `<path d="${areaPath}" fill="var(--accent)" class="chart-area"/>`;
  let linePath = '';
  data.forEach((d,i)=>{
    const x = padding.left + (chartWidth * i / (data.length-1 || 1));
    const y = padding.top + chartHeight - (d.value / maxVal * chartHeight);
    linePath += `${i===0 ? 'M' : 'L'} ${x} ${y} `;
    svg += `<circle cx="${x}" cy="${y}" r="5" fill="var(--accent)" class="chart-dot" data-index="${i}"/>`;
    const showEvery = days > 30 ? 7 : days > 14 ? 3 : 1;
    if (i % showEvery === 0 || i === data.length - 1) svg += `<text x="${x}" y="${height - padding.bottom + 20}" class="chart-label" text-anchor="middle">${d.label}</text>`;
  });
  svg += `<path d="${linePath}" class="chart-path"/>`;
  svg += '</svg>';
  chart.innerHTML = svg;
}

/* Category Pie Chart - smaller radius and theme colors */
async function renderCategoryPieChart() {
  if (!window.Chart) return;
  const sales = await loadSales();
  const categories = {};
  sales.forEach(s => s.items.forEach(item => {
    const cat = item.category || 'Other';
    categories[cat] = (categories[cat] || 0) + (item.price * item.qty);
  }));

  const labels = Object.keys(categories);
  const values = labels.map(l => categories[l]);
  const palette = [THEME_COLORS.accent, THEME_COLORS.teal, THEME_COLORS.muted, THEME_COLORS.warning, THEME_COLORS.danger, THEME_COLORS.violet];

  const ctx = ensureCanvasIn('categoryChart', 'categoryCanvas');
  if (!ctx) return;
  if (categoryChart) categoryChart.destroy();

  categoryChart = new Chart(ctx.getContext('2d'), {
    type: 'pie',
    data: { labels, datasets: [{ data: values, backgroundColor: labels.map((_,i) => palette[i % palette.length]), hoverOffset: 8 }] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { color: THEME_COLORS.muted } },
        tooltip: { callbacks: { label: ctx => `${ctx.label}: ₹${money(ctx.raw)} (${((ctx.raw / (values.reduce((a,b)=>a+b,0)||1))*100).toFixed(1)}%)` } } },
      radius: '70%' // smaller radius
    }
  });
}

/* Payments multi-line chart (Cash, Card, Online, Pending) */
async function renderPaymentsMultiLineChart(referenceData /* array of {date,label,value} */) {
  if (!window.Chart) return;
  const sales = await loadSales();
  const labels = referenceData.map(d => d.label);
  const dates = referenceData.map(d => d.date);

  // Prepare totals per payment type for each date
  const methods = ['cash', 'card', 'online', 'pending'];
  const methodTotals = {
    cash: dates.map(dateStr => sales.filter(s => s.date.slice(0,10) === dateStr && s.paymentMethod === 'cash').reduce((a,b)=>a+b.total,0)),
    card: dates.map(dateStr => sales.filter(s => s.date.slice(0,10) === dateStr && s.paymentMethod === 'card').reduce((a,b)=>a+b.total,0)),
    online: dates.map(dateStr => sales.filter(s => s.date.slice(0,10) === dateStr && (s.paymentMethod === 'online' || s.paymentMethod === 'upi')).reduce((a,b)=>a+b.total,0)),
    pending: dates.map(dateStr => sales.filter(s => s.date.slice(0,10) === dateStr && s.paymentMethod === 'pending').reduce((a,b)=>a+b.total,0))
  };

  // colors & gradients
  const ctx = ensureCanvasIn('paymentChart', 'paymentsCanvas');
  if (!ctx) return;
  if (paymentsLineChart) paymentsLineChart.destroy();

  const ctx2d = ctx.getContext('2d');

  // helpers to create gradients
  const createGradient = (startColor, endColor) => {
    const g = ctx2d.createLinearGradient(0, 0, 0, ctx.height || 300);
    g.addColorStop(0, startColor);
    g.addColorStop(1, endColor);
    return g;
  };

  const datasets = [
    {
      label: 'Cash',
      data: methodTotals.cash,
      borderColor: THEME_COLORS.accent,
      backgroundColor: createGradient('rgba(16,185,129,0.16)', 'rgba(16,185,129,0.02)'),
      tension: 0.36,
      fill: true,
      pointRadius: 3,
      pointHoverRadius: 6,
      borderWidth: 2.5
    },
    {
      label: 'Card',
      data: methodTotals.card,
      borderColor: THEME_COLORS.violet,
      backgroundColor: createGradient('rgba(139,92,246,0.14)', 'rgba(139,92,246,0.02)'),
      tension: 0.36,
      fill: true,
      pointRadius: 3,
      pointHoverRadius: 6,
      borderWidth: 2.5
    },
    {
      label: 'Online',
      data: methodTotals.online,
      borderColor: THEME_COLORS.teal,
      backgroundColor: createGradient('rgba(6,182,212,0.14)', 'rgba(6,182,212,0.02)'),
      tension: 0.36,
      fill: true,
      pointRadius: 3,
      pointHoverRadius: 6,
      borderWidth: 2.5
    },
    {
      label: 'Pending',
      data: methodTotals.pending,
      borderColor: THEME_COLORS.warning,
      backgroundColor: createGradient('rgba(245,158,11,0.14)', 'rgba(245,158,11,0.02)'),
      tension: 0.36,
      fill: true,
      pointRadius: 3,
      pointHoverRadius: 6,
      borderWidth: 2.5
    }
  ];

  paymentsLineChart = new Chart(ctx2d, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      stacked: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: THEME_COLORS.muted },
          // default onClick toggles visibility, keep it
        },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ₹${money(ctx.parsed.y)}`
          }
        }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: THEME_COLORS.muted } },
        y: { ticks: { callback: v => '₹' + money(v), color: THEME_COLORS.muted }, grid: { color: 'rgba(255,255,255,0.04)' } }
      }
    }
  });
}

/* create/ensure canvas in container for Chart.js, handle DPR for crispness */
function ensureCanvasIn(containerId, canvasId) {
  const container = document.getElementById(containerId);
  if (!container) return null;
  let canvas = document.getElementById(canvasId);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = canvasId;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(canvas);
  }
  // Set proper pixel size for crispness
  const dpr = window.devicePixelRatio || 1;
  const rectW = Math.max(300, container.clientWidth || 300);
  const rectH = Math.max(200, container.clientHeight || 250);
  canvas.width = Math.round(rectW * dpr);
  canvas.height = Math.round(rectH * dpr);
  canvas.style.width = rectW + 'px';
  canvas.style.height = rectH + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return canvas;
}

/* == Customers == */
function renderCustomerSelects(customers = null) {
  // If customers not provided, try to load from localStorage as fallback
  if (!customers) {
    customers = loadJson(LS.customers, []);
  }
  const selects = ['customerSelect', 'msg_customer'];
  selects.forEach(id => {
    const sel = $(id);
    if (!sel) return;
    sel.innerHTML = '<option value="">Select customer</option>';
    customers.forEach((c,i) => {
      const customerId = c.id || i;
      sel.innerHTML += `<option value="${customerId}">${c.name} - ${c.phone}</option>`;
    });
  });
}

$('addCustomer').addEventListener('click', async () => {
  const name = $('cust_name').value.trim();
  const phone = $('cust_phone').value.trim();
  const email = $('cust_email').value.trim();
  const address = $('cust_address').value.trim();
  if (!name || !phone) { alert('Name and phone required'); return; }
  if (phone.length !== 10 || isNaN(phone)) { alert('Invalid phone number'); return; }
  
  try {
    await CustomersAPI.create({ name, phone, email, address });
    $('cust_name').value=''; $('cust_phone').value=''; $('cust_email').value=''; $('cust_address').value='';
    alert('Customer added!');
    await loadAndRenderCustomers();
  } catch (error) {
    console.error('Failed to add customer:', error);
    alert('Failed to add customer: ' + (error.message || 'Please try again.'));
  }
});

async function renderCustomers(customers = null) {
  if (!customers) {
    customers = await loadCustomers();
  }
  const sales = await loadSales();
  
  // Map customer IDs for matching with sales
  const customerMap = {};
  customers.forEach((c, i) => {
    customerMap[c.id || i] = c;
  });
  
  const stats = customers.map(c => {
    const customerId = c.id;
    // Match sales by customerId (can be ID or index)
    const customerSales = sales.filter(s => {
      if (s.customerId === customerId) return true;
      // Also check by index for backward compatibility
      const idx = customers.indexOf(c);
      return s.customerId == idx;
    });
    const total = customerSales.reduce((sum, s) => sum + s.total, 0);
    const visits = customerSales.length;
    return { customer: c, total, visits };
  }).sort((a,b)=>b.total-a.total);

  let html = '';
  stats.forEach(({customer, total, visits}) => {
    let badge = 'bronze';
    if (total > 50000) badge = 'gold';
    else if (total > 20000) badge = 'silver';
    html += `<div class="customer-card">
      <div class="customer-header">
        <div class="customer-name">${customer.name}</div>
        <span class="customer-badge badge-${badge}">${badge.toUpperCase()}</span>
      </div>
      <div class="muted" style="margin-bottom:4px">${customer.phone}</div>
      <div style="display:flex;justify-content:space-between;margin-top:8px">
        <span class="muted">Total Spent: ₹${money(total)}</span>
        <span class="muted">${visits} visits</span>
      </div>
    </div>`;
  });
  if ($('customersList')) $('customersList').innerHTML = html || '<div class="muted">No customers yet</div>';
}

$('sendSMS').addEventListener('click', async () => {
  const customerId = $('msg_customer').value;
  const msg = $('msg_text').value.trim();
  if (!customerId || !msg) { alert('Select customer and enter message'); return; }
  const customers = await loadCustomers();
  const customer = customers.find(c => (c.id || customers.indexOf(c)) == customerId);
  if (!customer) { alert('Customer not found'); return; }
  alert(`SMS sent to ${customer.name} (${customer.phone})\n\n"${msg}"\n\n(Demo mode - SMS not actually sent)`);
  $('msg_text').value = '';
});

$('sendWhatsApp').addEventListener('click', async () => {
  const customerId = $('msg_customer').value;
  const msg = $('msg_text').value.trim();
  if (!customerId || !msg) { alert('Select customer and enter message'); return; }
  const customers = await loadCustomers();
  const customer = customers.find(c => (c.id || customers.indexOf(c)) == customerId);
  if (!customer) { alert('Customer not found'); return; }
  const phone = customer.phone.replace(/\D/g,'').slice(-10);
  if (!phone) { alert('Customer phone invalid'); return; }
  const url = `https://wa.me/91${phone}?text=${encodeURIComponent(msg)}`;
  window.open(url, '_blank');
});

/* == Payments rendering & actions == */
async function renderPayments() {
  const sales = await loadSales();
  let cashTotal = 0, onlineTotal = 0, pendingTotal = 0;
  let cardTotal = 0;
  sales.forEach(s => {
    if (s.paymentMethod === 'cash') cashTotal += s.total;
    else if (s.paymentMethod === 'online' || s.paymentMethod === 'upi') onlineTotal += s.total;
    else if (s.paymentMethod === 'pending') pendingTotal += s.total;
    else if (s.paymentMethod === 'card') cardTotal += s.total;
  });

  if ($('pay_cash')) $('pay_cash').innerText = '₹' + money(cashTotal);
  if ($('pay_online')) $('pay_online').innerText = '₹' + money(onlineTotal + cardTotal); // online + card combined display maybe
  if ($('pay_pending')) $('pay_pending').innerText = '₹' + money(pendingTotal);

  const customers = await loadCustomers();
  let tbody = '';
  sales.slice(-20).reverse().forEach((s,i) => {
    const date = new Date(s.date).toLocaleDateString('en-IN') + ' ' + new Date(s.date).toLocaleTimeString('en-IN', {hour:'2-digit', minute:'2-digit'});
    const custNameFromList = (s.customerId !== null && s.customerId !== '' && customers[s.customerId]) ? customers[s.customerId].name : '';
    const custPhoneFromList = (s.customerId !== null && s.customerId !== '' && customers[s.customerId]) ? customers[s.customerId].phone : '';
    const custName = (s.customerName && s.customerName.trim()) || custNameFromList || '-';
    const custPhone = (s.customerPhone && s.customerPhone.trim()) || custPhoneFromList || '';
    const custPhoneMarkup = custPhone ? `<div class="muted">${custPhone}</div>` : '';
    tbody += `<tr>
      <td>${s.id}</td>
      <td>${date}</td>
      <td>₹${money(s.total)}</td>
      <td><span class="payment-tag tag-${s.paymentMethod}">${s.paymentMethod}</span></td>
      <td>${custName}${custPhoneMarkup}</td>
      <td>${s.paid ? '<span style="color:var(--accent)">✓ Paid</span>' : '<button class="small" onclick="markPaid('+i+')">Mark Paid</button>'}</td>
    </tr>`;
  });
  if ($('paymentTableBody')) $('paymentTableBody').innerHTML = tbody;

  const pending = sales.filter(s => !s.paid);
  let pendingHTML = '';
  pending.forEach(s => {
    const custNameFromList = (s.customerId !== null && s.customerId !== '' && customers[s.customerId]) ? customers[s.customerId].name : '';
    const custPhoneFromList = (s.customerId !== null && s.customerId !== '' && customers[s.customerId]) ? customers[s.customerId].phone : '';
    const custName = (s.customerName && s.customerName.trim()) || custNameFromList || 'Unknown';
    const custPhone = (s.customerPhone && s.customerPhone.trim()) || custPhoneFromList || '';
    const date = new Date(s.date).toLocaleDateString('en-IN');
    const phoneLine = custPhone ? `<br>${custPhone}` : '';
    pendingHTML += `<div class="customer-card">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div><strong>${custName}</strong><div class="muted">${s.id} - ${date}${phoneLine}</div></div>
        <div style="text-align:right"><div style="font-size:20px;font-weight:700;color:var(--danger)">₹${money(s.total)}</div>
        <button class="small" onclick="markPaidById('${s.id}')">Mark Paid</button></div>
      </div>
    </div>`;
  });
  if ($('pendingPaymentsList')) $('pendingPaymentsList').innerHTML = pendingHTML || '<div class="muted">No pending payments</div>';
}

window.markPaid = async function(reversedIdx) {
  try {
    const sales = await loadSales();
    const idx = sales.length - 1 - reversedIdx;
    if (sales[idx]) {
      await SalesAPI.markPaid(sales[idx].id);
      alert('Payment marked as paid!');
      await renderPayments();
    }
  } catch (error) {
    console.error('Failed to mark payment:', error);
    alert('Failed to mark payment: ' + (error.message || 'Please try again.'));
  }
};

window.markPaidById = async function(id) {
  try {
    await SalesAPI.markPaid(id);
    alert('Payment marked as paid!');
    await renderPayments();
  } catch (error) {
    console.error('Failed to mark payment:', error);
    alert('Failed to mark payment: ' + (error.message || 'Please try again.'));
  }
};

/* == Products CRUD & sample import == */
$('addProduct').addEventListener('click', async () => {
  const name = $('p_name').value.trim();
  const barcode = $('p_barcode').value.trim();
  const category = $('p_cat').value.trim();
  const price = parseFloat($('p_price').value) || 0;
  const cost = parseFloat($('p_cost').value) || 0;
  const gst = parseInt($('p_gst').value) || 0;
  const qty = parseInt($('p_qty').value) || 0;
  if (!name) { alert('Product name required'); return; }
  
  const productId = $('p_name').dataset.productId;
  
  try {
    if (productId) {
      // Update existing product - send null for empty strings
      await ProductsAPI.update({
        id: parseInt(productId),
        name,
        barcode: barcode || null,
        category: category || null,
        price,
        cost,
        gst,
        qty
      });
      alert('Product updated!');
    } else {
      // Check if barcode exists (only if barcode is provided)
      if (barcode) {
        const products = await loadProducts();
        if (products.find(p => p.barcode === barcode)) {
          alert('Barcode already exists!');
          return;
        }
      }
      // Create new product - send null for empty strings
      await ProductsAPI.create({ 
        name, 
        barcode: barcode || null, 
        category: category || null, 
        price, 
        cost, 
        gst, 
        qty 
      });
      alert('Product added!');
    }
    $('clearForm').click();
    await loadAndRenderProducts();
  } catch (error) {
    console.error('Failed to save product:', error);
    alert('Failed to save product: ' + (error.message || 'Please try again.'));
  }
});

$('clearForm').addEventListener('click', () => {
  if ($('p_name')) {
    $('p_name').value='';
    $('p_name').dataset.productId = '';
  }
  if ($('p_barcode')) $('p_barcode').value='';
  if ($('p_cat')) $('p_cat').value='';
  if ($('p_price')) $('p_price').value='0';
  if ($('p_cost')) $('p_cost').value='0';
  if ($('p_gst')) $('p_gst').value='0';
  if ($('p_qty')) $('p_qty').value='0';
});

async function renderProducts(productsParam = null) {
  const products = productsParam || await loadProducts();
  const search = ($('search') ? $('search').value.toLowerCase() : '');
  const filtered = products.filter(p =>
    p.name.toLowerCase().includes(search) ||
    (p.category && p.category.toLowerCase().includes(search)) ||
    (p.barcode && p.barcode.includes(search))
  );
  let html = '';
  filtered.forEach((p, idx) => {
    let stockClass='stock-good', stockText='In Stock';
    if (p.qty === 0) { stockClass='stock-out'; stockText='Out of Stock'; }
    else if (p.qty < 10) { stockClass='stock-low'; stockText='Low Stock'; }
    const cardClass = p.qty < 10 ? 'product-card low-stock' : 'product-card';
    const productId = p.id || idx;
    html += `<div class="${cardClass}" onclick="editProduct('${productId}')">
      <div class="product-name">${p.name}</div>
      <div class="muted">${p.category || 'Uncategorized'}</div>
      <div class="product-price">₹${money(p.price)}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px">
        <span class="stock-badge ${stockClass}">${stockText}</span>
        <span style="font-weight:600">${p.qty} units</span>
      </div>
      ${p.barcode ? `<div class="muted" style="margin-top:4px;font-size:11px">🏷️ ${p.barcode}</div>` : ''}
    </div>`;
  });
  if ($('productGrid')) $('productGrid').innerHTML = html || '<div class="muted">No products found</div>';
}

window.editProduct = async function(productId) {
  const products = await loadProducts();
  const p = products.find(prod => (prod.id && prod.id == productId) || products.indexOf(prod) == productId);
  if (!p) return;
  if (confirm(`Edit ${p.name}?`)) {
    $('p_name').value = p.name;
    $('p_barcode').value = p.barcode || '';
    $('p_cat').value = p.category || '';
    $('p_price').value = p.price;
    $('p_cost').value = p.cost || 0;
    $('p_gst').value = p.gst;
    $('p_qty').value = p.qty;
    // Store product ID for update
    $('p_name').dataset.productId = p.id || '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
};

if ($('search')) $('search').addEventListener('input', renderProducts);

/* Stock receive */
$('recv_btn').addEventListener('click', async () => {
  const productId = parseInt($('recv_product').value);
  const qty = parseInt($('recv_qty').value) || 0;
  if (!productId || qty <= 0) { alert('Select product and quantity'); return; }
  
  try {
    const products = await loadProducts();
    const product = products.find(p => p.id == productId);
    if (!product) { alert('Product not found'); return; }
    
    await ProductsAPI.update({
      id: product.id,
      name: product.name,
      barcode: product.barcode || null,
      category: product.category || null,
      price: product.price,
      cost: product.cost || 0,
      gst: product.gst,
      qty: product.qty + qty
    });
    
    alert(`Added ${qty} units to ${product.name}`);
    $('recv_qty').value = '1';
    await loadAndRenderProducts();
  } catch (error) {
    console.error('Failed to update stock:', error);
    alert('Failed to update stock: ' + (error.message || 'Please try again.'));
  }
});

/* == Online page == */
async function renderOnlinePage() {
  const products = await loadProducts();
  const goodStock = products.filter(p => p.qty >= 10);
  const lowStock = products.filter(p => p.qty < 10 && p.qty > 0);
  let goodHTML='', lowHTML='';
  goodStock.forEach(p => {
    goodHTML += `<div class="customer-card">
      <div style="display:flex;justify-content:space-between">
        <div><strong>${p.name}</strong><div class="muted">${p.category || 'Uncategorized'}</div></div>
        <div style="text-align:right"><div style="font-size:20px;font-weight:700;color:var(--accent)">₹${money(p.price)}</div>
        <span class="stock-badge stock-good">${p.qty} in stock</span></div>
      </div></div>`;
  });
  lowStock.forEach(p => {
    lowHTML += `<div class="customer-card">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div><strong>${p.name}</strong><div class="muted">${p.category || 'Uncategorized'}</div></div>
        <div style="text-align:right"><div style="font-size:16px;font-weight:600">₹${money(p.price)}</div>
        <span class="stock-badge stock-low">${p.qty} left</span></div>
      </div></div>`;
  });
  if ($('onlineProductsList')) $('onlineProductsList').innerHTML = goodHTML || '<div class="muted">No products with good stock</div>';
  if ($('lowStockList')) $('lowStockList').innerHTML = lowHTML || '<div class="muted">No low stock items</div>';
}

/* == Tax report == */
function renderTaxReport() {
  const from = $('tax_from').value;
  const to = $('tax_to').value;
  if (!from || !to) {
    const today = new Date().toISOString().slice(0,10);
    if ($('tax_from')) $('tax_from').value = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0,10);
    if ($('tax_to')) $('tax_to').value = today;
  }
}

$('generateTaxReport').addEventListener('click', async () => {
  const from = new Date($('tax_from').value);
  const to = new Date($('tax_to').value);
  if (!$('tax_from').value || !$('tax_to').value) { alert('Select date range'); return; }
  const sales = (await loadSales()).filter(s => {
    const saleDate = new Date(s.date);
    return saleDate >= from && saleDate <= to;
  });
  let totalSales = 0;
  const gstBreakdown = {5:0,12:0,18:0,28:0};
  sales.forEach(s => {
    totalSales += s.total;
    s.items.forEach(item => {
      const itemSub = item.price * item.qty;
      const itemTax = itemSub * (item.gst / 100);
      if (gstBreakdown[item.gst] !== undefined) gstBreakdown[item.gst] += itemTax;
    });
  });
  const totalTax = Object.values(gstBreakdown).reduce((a,b)=>a+b,0);
  if ($('tax_total_sales')) $('tax_total_sales').innerText = '₹' + money(totalSales);
  if ($('tax_gst5')) $('tax_gst5').innerText = '₹' + money(gstBreakdown[5] || 0);
  if ($('tax_gst12')) $('tax_gst12').innerText = '₹' + money(gstBreakdown[12] || 0);
  if ($('tax_gst18')) $('tax_gst18').innerText = '₹' + money(gstBreakdown[18] || 0);
  if ($('tax_gst28')) $('tax_gst28').innerText = '₹' + money(gstBreakdown[28] || 0);
  if ($('tax_total')) $('tax_total').innerText = '₹' + money(totalTax);

  let tbody = '';
  sales.forEach(s => {
    const date = new Date(s.date).toLocaleDateString('en-IN');
    tbody += `<tr>
      <td>${s.id}</td>
      <td>${date}</td>
      <td>₹${money(s.subtotal)}</td>
      <td>₹${money(s.tax)}</td>
      <td>₹${money(s.total)}</td>
    </tr>`;
  });
  if ($('taxDetailsBody')) $('taxDetailsBody').innerHTML = tbody || '<tr><td colspan="5" style="text-align:center" class="muted">No transactions in this period</td></tr>';
});

$('downloadTaxReport').addEventListener('click', async () => {
  const fromVal = $('tax_from').value;
  const toVal = $('tax_to').value;
  if (!fromVal || !toVal) { alert('Generate report first'); return; }
  const from = new Date(fromVal);
  const to = new Date(toVal);
  const sales = (await loadSales()).filter(s => {
    const saleDate = new Date(s.date);
    return saleDate >= from && saleDate <= to;
  });
  let csv = 'Invoice ID,Date,Subtotal,Tax,Total,Payment Method,Customer\n';
  const customers = await loadCustomers();
  sales.forEach(s => {
    const date = new Date(s.date).toLocaleDateString('en-IN');
    const custName = (s.customerId !== null && s.customerId !== '' && customers[s.customerId]) ? customers[s.customerId].name : '-';
    csv += `${s.id},${date},${s.subtotal.toFixed(2)},${s.tax.toFixed(2)},${s.total.toFixed(2)},${s.paymentMethod},${custName}\n`;
  });
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tax_report_${fromVal}_to_${toVal}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

/* == Initialization == */
async function init() {
  await renderSelects();
  // Load customers from backend
  await loadAndRenderCustomers().catch(err => {
    console.error('Failed to load customers on init:', err);
  });
  await loadAndRenderProducts();
  renderCart();
  await renderAnalytics();
  await renderPayments();
  renderTaxReport();

  qa('.chart-tab').forEach(t => t.classList.remove('active'));
  const defaultTab = qa('.chart-tab').find(t => t.dataset.period == chartPeriod) || qa('.chart-tab')[0];
  if (defaultTab) defaultTab.classList.add('active');
}

/* == Attach global handlers placeholder == */
function attachEventListeners() {
  // placeholder for future global listeners
}

/* End of file */
