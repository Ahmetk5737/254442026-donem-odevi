import {
  initStudents,
  findStudentName,
  saveAnswerKey,
  getAnswerKey,
  deleteAnswerKey,
  getResults,
  saveResult,
  clearResultsKeepKey,
  exportResultsCsv
} from './storage.js';
import { processFormFrame } from './vision.js';

const els = {
  desktopGate: document.getElementById('desktopGate'),
  mobileApp: document.getElementById('mobileApp'),
  btnPrintDesktop: document.getElementById('btnPrintDesktop'),
  btnOpenForm: document.getElementById('btnOpenForm'),
  chkTripleVerify: document.getElementById('chkTripleVerify'),
  tabs: [...document.querySelectorAll('.tab')],
  panels: {
    key: document.getElementById('tab-key'),
    scan: document.getElementById('tab-scan'),
    results: document.getElementById('tab-results')
  },
  cameraSection: document.getElementById('cameraSection'),
  video: document.getElementById('videoEl'),
  overlay: document.getElementById('overlayCanvas'),
  work: document.getElementById('workCanvas'),
  verifyBadge: document.getElementById('verifyBadge'),
  rotateWarning: document.getElementById('rotateWarning'),
  btnToggleCam: document.getElementById('btnToggleCam'),
  btnTorch: document.getElementById('btnTorch'),
  statusMsg: document.getElementById('statusMsg'),
  keySummary: document.getElementById('keySummary'),
  keyGrid: document.getElementById('keyGrid'),
  btnDeleteKey: document.getElementById('btnDeleteKey'),
  lastScanCard: document.getElementById('lastScanCard'),
  resultsList: document.getElementById('resultsList'),
  btnExportCsv: document.getElementById('btnExportCsv'),
  btnClearResults: document.getElementById('btnClearResults'),
  successPopup: document.getElementById('successPopup'),
  successPopupText: document.getElementById('successPopupText'),
  btnCloseSuccess: document.getElementById('btnCloseSuccess'),
  errorPopup: document.getElementById('errorPopup'),
  errorPopupText: document.getElementById('errorPopupText'),
  btnCloseError: document.getElementById('btnCloseError')
};

let activeTab = 'key';
let stream = null;
let torchOn = false;
let rafId = null;
let lastProcessTime = 0;
let rotateTimer = null;
let verifyChain = [];
let scanCooldownUntil = 0;

function isMobileDevice() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || window.innerWidth <= 820;
}

function showSuccessPopup(text) {
  els.successPopupText.textContent = text;
  els.successPopup.classList.remove('hidden');
}

function showErrorPopup(text) {
  els.errorPopupText.textContent = text;
  els.errorPopup.classList.remove('hidden');
}

function showRotateWarning() {
  els.rotateWarning.classList.remove('hidden');
  clearTimeout(rotateTimer);
  rotateTimer = setTimeout(() => {
    els.rotateWarning.classList.add('hidden');
  }, 2100); // En az 2 saniye
}

function showVerifyStep(stepText) {
  els.verifyBadge.textContent = `✓ ${stepText}`;
  els.verifyBadge.classList.remove('hidden');
  setTimeout(() => {
    els.verifyBadge.classList.add('hidden');
  }, 1000);
}

function setTab(tab) {
  if (tab === 'scan' && !getAnswerKey()) {
    showErrorPopup('Cevap anahtarı kaydedilmeden öğrenci formu okutulamaz! Önce Anahtar sekmesinde 000000000 numaralı formu okutun.');
    return;
  }
  activeTab = tab;
  els.tabs.forEach((t) => {
    const isAct = t.dataset.tab === tab;
    t.classList.toggle('active', isAct);
    t.setAttribute('aria-selected', String(isAct));
  });
  Object.entries(els.panels).forEach(([k, p]) => {
    p.classList.toggle('hidden', k !== tab);
    p.classList.toggle('active', k === tab);
  });
  els.cameraSection.classList.toggle('hidden', tab === 'results');
  verifyChain = [];
}

function renderKey() {
  const key = getAnswerKey();
  if (!key) {
    els.keySummary.textContent = 'Henüz cevap anahtarı kaydedilmedi.';
    els.keyGrid.innerHTML = '';
    return;
  }
  const activeCount = key.filter((a) => a.status === 'MARKED').length;
  els.keySummary.textContent = `Kayıtlı anahtar · Değerlendirilecek soru: ${activeCount}`;
  els.keyGrid.innerHTML = key
    .map((a, i) => `<div class="q-cell"><strong>${i + 1}</strong>: ${a.value || '-'}</div>`)
    .join('');
}

function evaluateAnswers(studentAnswers, key) {
  let correct = 0, wrong = 0, blank = 0, duplicate = 0, keyCount = 0;
  const cards = [];

  for (let i = 0; i < 25; i++) {
    const k = key[i];
    const s = studentAnswers[i];
    const hasKey = k && k.status === 'MARKED';
    if (hasKey) keyCount++;

    if (s.status === 'DUPLICATE') {
      duplicate++;
      wrong++;
      cards.push({ q: i + 1, label: 'M', cls: 'c-dup', text: 'Yanlış (Mükerrer)' });
    } else if (s.status === 'BLANK' || !s.value) {
      blank++;
      cards.push({ q: i + 1, label: 'B', cls: 'c-blank', text: 'Boş' });
    } else if (hasKey && s.value === k.value) {
      correct++;
      cards.push({ q: i + 1, label: 'D', cls: 'c-ok', text: 'Doğru' });
    } else {
      wrong++;
      cards.push({ q: i + 1, label: 'Y', cls: 'c-bad', text: 'Yanlış' });
    }
  }

  const denom = keyCount > 0 ? keyCount : 25;
  const score = Number(((correct / denom) * 100).toFixed(2));
  return { correct, wrong, blank, duplicate, score, cards };
}

function renderResults() {
  const list = getResults();
  if (!list.length) {
    els.resultsList.innerHTML = '<div class="muted">Henüz kayıtlı sonuç yok.</div>';
    return;
  }

  els.resultsList.innerHTML = list
    .map((r) => {
      const nameText = r.studentName || promptMissingName(r);
      const miniHtml = r.cards
        .map((c) => `<span class="mini-card ${c.cls}" title="${c.q}. Soru: ${c.text}">${c.label}</span>`)
        .join('');
      return `
        <article class="result-card">
          <div><strong>${r.studentNo}</strong> — ${r.studentName || 'Sistemde Bulunamadı'}</div>
          <div class="muted">Puan: <strong>${r.score}</strong> | D: ${r.correct} | Y: ${r.wrong} | B: ${r.blank}</div>
          <div class="cards-row">${miniHtml}</div>
        </article>
      `;
    })
    .join('');
}

function promptMissingName(r) {
  return 'Sistemde Bulunamadı';
}

function drawOverlay(corners) {
  const ctx = els.overlay.getContext('2d');
  ctx.clearRect(0, 0, els.overlay.width, els.overlay.height);
  if (!corners) return;
  const pts = [corners.tl, corners.tr, corners.br, corners.bl];
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.stroke();
}

function handleVerifiedReading(reading) {
  const sig = `${reading.studentNo}|${reading.answers.map((a) => a.value || a.status).join(',')}`;

  if (els.chkTripleVerify.checked) {
    if (verifyChain.length > 0 && verifyChain[verifyChain.length - 1] !== sig) {
      verifyChain = [sig];
      els.statusMsg.textContent = 'Ardışık okumalar uyuşmadı, doğrulama sıfırlandı.';
      return;
    }
    if (!verifyChain.length || verifyChain[verifyChain.length - 1] === sig) {
      verifyChain.push(sig);
    }

    if (verifyChain.length === 1) {
      showVerifyStep('1/3');
      return;
    }
    if (verifyChain.length === 2) {
      showVerifyStep('2/3');
      return;
    }
    verifyChain = [];
  }

  scanCooldownUntil = Date.now() + 2500;

  if (activeTab === 'key') {
    if (reading.studentNo !== '000000000') {
      showErrorPopup(`Cevap anahtarı için numara 000000000 olmalıdır. Okunan: ${reading.studentNo}`);
      return;
    }
    saveAnswerKey(reading.answers);
    renderKey();
    showSuccessPopup('Cevap anahtarı başarıyla okundu ve kaydedildi.');
    return;
  }

  if (activeTab === 'scan') {
    const key = getAnswerKey();
    if (!key) {
      showErrorPopup('Cevap anahtarı kaydedilmeden öğrenci formu okutulamaz!');
      return;
    }
    let studentName = findStudentName(reading.studentNo);
    if (!studentName) {
      const manual = prompt(`Öğrenci (${reading.studentNo}) sistemde yok. Ad Soyad girin:`);
      studentName = manual ? manual.trim() : '';
    }
    const evalRes = evaluateAnswers(reading.answers, key);
    const entry = {
      studentNo: reading.studentNo,
      studentName,
      ...evalRes,
      createdAt: new Date().toISOString()
    };
    saveResult(entry);
    renderResults();
    els.lastScanCard.innerHTML = `
      <div><strong>${entry.studentNo}</strong> — ${entry.studentName || 'Sistemde Bulunamadı'}</div>
      <div>Puan: <strong>${entry.score}</strong> (D:${entry.correct}, Y:${entry.wrong}, B:${entry.blank})</div>
    `;
    showSuccessPopup(`Öğrenci ${entry.studentNo} okundu · Puan: ${entry.score}`);
  }
}

function loop(now) {
  rafId = requestAnimationFrame(loop);
  if (!stream || els.video.readyState < 2) return;
  if (now - lastProcessTime < 220) return;
  lastProcessTime = now;

  const w = 640;
  const h = Math.round((els.video.videoHeight / els.video.videoWidth) * w) || 480;
  els.work.width = w;
  els.work.height = h;
  els.overlay.width = w;
  els.overlay.height = h;

  const wctx = els.work.getContext('2d', { willReadFrequently: true });
  wctx.drawImage(els.video, 0, 0, w, h);

  if (Date.now() < scanCooldownUntil) return;

  const frame = wctx.getImageData(0, 0, w, h);
  const res = processFormFrame(frame);

  drawOverlay(res.corners);

  if (res.status === 'WRONG_ORIENTATION') {
    showRotateWarning();
    els.statusMsg.textContent = res.message;
    return;
  }
  if (res.status !== 'OK') {
    els.statusMsg.textContent = res.message;
    return;
  }

  els.statusMsg.textContent = `Form algılandı · No: ${res.studentNo}`;
  handleVerifiedReading(res);
}

async function toggleCamera() {
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
    cancelAnimationFrame(rafId);
    els.btnToggleCam.textContent = 'Kamerayı Aç';
    els.btnTorch.disabled = true;
    return;
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    els.video.srcObject = stream;
    await els.video.play();
    els.btnToggleCam.textContent = 'Kamerayı Kapat';

    const track = stream.getVideoTracks()[0];
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    if (caps.torch) {
      els.btnTorch.disabled = false;
    } else {
      els.btnTorch.disabled = true;
      els.statusMsg.textContent = 'Kamera açık. Bu cihazda fener kontrolü desteklenmiyor.';
    }
    rafId = requestAnimationFrame(loop);
  } catch (err) {
    showErrorPopup(`Kamera açılamadı: ${err.message || 'İzin reddedildi.'}`);
  }
}

async function toggleTorch() {
  if (!stream) return;
  const track = stream.getVideoTracks()[0];
  try {
    torchOn = !torchOn;
    await track.applyConstraints({ advanced: [{ torch: torchOn }] });
    els.btnTorch.textContent = `Fener: ${torchOn ? 'Açık' : 'Kapalı'}`;
  } catch {
    els.statusMsg.textContent = 'Fener durumu değiştirilemedi.';
  }
}

function bindEvents() {
  els.btnPrintDesktop?.addEventListener('click', () => {
    document.getElementById('formFrameDesktop').contentWindow?.print();
  });
  els.btnOpenForm?.addEventListener('click', () => window.open('form.html', '_blank'));

  els.tabs.forEach((btn) => btn.addEventListener('click', () => setTab(btn.dataset.tab)));
  els.btnToggleCam.addEventListener('click', toggleCamera);
  els.btnTorch.addEventListener('click', toggleTorch);

  els.btnDeleteKey.addEventListener('click', () => {
    if (confirm('Cevap anahtarı silinsin mi?')) {
      deleteAnswerKey();
      renderKey();
    }
  });

  els.btnExportCsv.addEventListener('click', exportResultsCsv);
  els.btnClearResults.addEventListener('click', () => {
    if (confirm('Tüm sonuçlar silinsin mi? (Cevap anahtarı korunacaktır.)')) {
      clearResultsKeepKey();
      renderResults();
    }
  });

  els.btnCloseSuccess.addEventListener('click', () => els.successPopup.classList.add('hidden'));
  els.btnCloseError.addEventListener('click', () => els.errorPopup.classList.add('hidden'));
}

function init() {
  initStudents();
  bindEvents();

  if (!isMobileDevice()) {
    els.desktopGate.classList.remove('hidden');
    return;
  }

  els.mobileApp.classList.remove('hidden');
  renderKey();
  renderResults();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();