// PDF BUILDER --
// PDF_IMAGES items: {kind:'image'|'pdf', dataUrl, name, bytes(for pdf), pageCount(for pdf)}
function handlePdfDrop(e) {
  e.preventDefault();
  document.getElementById('pdf-drop').classList.remove('drag');
  handlePdfFiles(e.dataTransfer.files);
}

// One at a time, so the pages come out in the order the photos were picked.
let PDF_READING = Promise.resolve();
function handlePdfFiles(files) {
  const list = Array.from(files), refused = [];
  const inp = document.getElementById('pdf-file-input'); if (inp) inp.value = '';   // the same file can be picked again
  PDF_READING = PDF_READING.then(async () => {
    for (const f of list) {
      try {
        if (['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(f.type)) {
          const dataUrl = await new Promise((ok, no) => { const x = new FileReader(); x.onload = () => ok(x.result); x.onerror = no; x.readAsDataURL(f); });
          PDF_IMAGES.push({ kind:'image', dataUrl, name:f.name, type:f.type });
        } else if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
          const bytes = new Uint8Array(await f.arrayBuffer()); let pageCount = '?';
          try { if (window.PDFLib) pageCount = (await PDFLib.PDFDocument.load(bytes, { ignoreEncryption:true })).getPageCount(); } catch (e) { /* counted later */ }
          PDF_IMAGES.push({ kind:'pdf', bytes, name:f.name, pageCount });
        } else refused.push(f.name);
      } catch (e) { refused.push(f.name); }
      renderPdfThumbs();
    }
    if (refused.length) appDialog(`Not added: ${refused.join(', ')}.\n\nUse JPG, PNG or PDF. If it is an iPhone HEIC photo, save it from Discord as a JPG.`, { tone:'warn', title:'Some files were left out' });
  });
  return PDF_READING;
}
// iPhone photos can be stored sideways with a note saying which way is up. The PDF
// ignores that note, so those are turned the right way first.
function jpegTurn(b) {
  if (b[0] !== 0xFF || b[1] !== 0xD8) return 1;
  for (let i = 2; i + 4 < b.length;) {
    if (b[i] !== 0xFF) return 1;
    const len = (b[i + 2] << 8) + b[i + 3];
    if (b[i + 1] === 0xE1 && String.fromCharCode(...b.slice(i + 4, i + 8)) === 'Exif') {
      const t = i + 10, le = b[t] === 0x49, u16 = o => le ? b[o] + (b[o + 1] << 8) : (b[o] << 8) + b[o + 1];
      const u32 = o => le ? u16(o) + u16(o + 2) * 65536 : u16(o) * 65536 + u16(o + 2);
      const d = t + u32(t + 4), n = u16(d);
      for (let k = 0; k < n; k++) if (u16(d + 2 + k * 12) === 0x0112) return u16(d + 10 + k * 12);
      return 1;
    }
    if (b[i + 1] === 0xDA) return 1;
    i += 2 + len;
  }
  return 1;
}
// Photos already here belong to the last claim until somebody says otherwise.
let PDF_CLAIM = '';
function pdfClaimChanged() {
  const sel = document.getElementById('pdf-removal'), next = sel.value, was = PDF_CLAIM;
  if (!PDF_IMAGES.length || !was || next === was) { PDF_CLAIM = next; return; }
  appDialog('The photos here were added for a different claim.', { tone:'warn', title:'Clear the last claim\u2019s photos?', ok:'Clear them', cancel:'Keep them',
    onClose: yes => { PDF_CLAIM = next; if (yes) clearPdfImages(); } });
}

function renderPdfThumbs() {
  const wrap = document.getElementById('pdf-thumbs');
  wrap.innerHTML = PDF_IMAGES.map((item,i)=>{
    if (item.kind === 'image') {
      return `<div class="pdf-thumb" title="${item.name}">
        <img src="${item.dataUrl}" alt="${item.name}">
        <button class="pdf-thumb-rm" onclick="removePdfImg(${i})">×</button>
      </div>`;
    } else {
      // PDF thumb — icon + page count
      return `<div class="pdf-thumb" title="${item.name} (${item.pageCount} page${item.pageCount===1?'':'s'})" style="background:var(--red-bg);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:4px">
        <svg viewBox="0 0 24 24" fill="none" style="width:26px;height:26px;color:var(--red)"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" stroke="currentColor" stroke-width="1.5"/><path d="M14 2v6h6" stroke="currentColor" stroke-width="1.5"/><text x="12" y="17" text-anchor="middle" fill="currentColor" style="font-size:5px;font-weight:bold;font-family:sans-serif">PDF</text></svg>
        <div style="font-size:9.5px;color:var(--red);font-weight:700;margin-top:1px;line-height:1">${item.pageCount}p</div>
        <button class="pdf-thumb-rm" onclick="removePdfImg(${i})">×</button>
      </div>`;
    }
  }).join('');
  document.getElementById('pdf-actions').style.display = PDF_IMAGES.length ? 'flex' : 'none';
  // Counter shows breakdown
  const imgCount = PDF_IMAGES.filter(x=>x.kind==='image').length;
  const pdfCount = PDF_IMAGES.filter(x=>x.kind==='pdf').length;
  const totalPages = PDF_IMAGES.reduce((s,x)=>s+(x.kind==='pdf'?(typeof x.pageCount==='number'?x.pageCount:1):1), 0);
  const parts = [];
  if (imgCount) parts.push(`${imgCount} image${imgCount!==1?'s':''}`);
  if (pdfCount) parts.push(`${pdfCount} PDF${pdfCount!==1?'s':''}`);
  document.getElementById('pdf-status').textContent = parts.length ? `${parts.join(' + ')} · ${totalPages} page${totalPages!==1?'s':''} total` : '';
}

function removePdfImg(i) {
  PDF_IMAGES.splice(i,1);
  renderPdfThumbs();
}

function clearPdfImages() {
  PDF_IMAGES=[];
  renderPdfThumbs();
}

async function buildPdf() {
  if (!PDF_IMAGES.length) { alert('Add at least one file first'); return; }
  if (!window.PDFLib) { alert('PDF library not loaded yet — please wait a second and try again'); return; }

  const statusEl = document.getElementById('pdf-status');
  statusEl.textContent = 'Building PDF…';

  const rid = document.getElementById('pdf-removal').value;
  const r = rid ? DB.find(x=>x.id==rid) : null;
  const filename = r ? `${r.oid||r.asin}_removal.pdf` : 'removal_photos.pdf';

  try {
    const { PDFDocument } = PDFLib;
    const outDoc = await PDFDocument.create();

    for (let i=0; i<PDF_IMAGES.length; i++) {
      const item = PDF_IMAGES[i];
      statusEl.textContent = `Building PDF… ${i+1}/${PDF_IMAGES.length}`;

      if (item.kind === 'image') {
        // Embed image (auto-detect PNG vs JPEG)
        const isPng = item.type === 'image/png' || /\.png$/i.test(item.name);
        // Convert dataUrl to bytes
        const b64 = item.dataUrl.split(',')[1];
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let j=0; j<bin.length; j++) bytes[j] = bin.charCodeAt(j);

        // PDF-lib supports JPG and PNG natively. WEBP/GIF need converting to PNG first via canvas.
        let img;
        if (isPng) {
          img = await outDoc.embedPng(bytes);
        } else if (item.type === 'image/jpeg' && jpegTurn(bytes) <= 1) {
          img = await outDoc.embedJpg(bytes);
        } else {
          // Convert other formats (webp, gif) to PNG via canvas
          const pngBytes = await convertImageToPng(item.dataUrl);
          img = await outDoc.embedPng(pngBytes);
        }
        const page = outDoc.addPage([img.width, img.height]);
        page.drawImage(img, { x:0, y:0, width:img.width, height:img.height });
      } else if (item.kind === 'pdf') {
        // Copy all pages from the source PDF into the output
        const srcDoc = await PDFDocument.load(item.bytes, {ignoreEncryption:true});
        const pageIdxs = srcDoc.getPageIndices();
        const copied = await outDoc.copyPages(srcDoc, pageIdxs);
        copied.forEach(p => outDoc.addPage(p));
      }
    }

    const outBytes = await outDoc.save();
    const blob = new Blob([outBytes], {type:'application/pdf'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
    const totalPages = outDoc.getPageCount();
    statusEl.textContent = `✓ ${filename} downloaded (${totalPages} page${totalPages!==1?'s':''})`;
  } catch (err) {
    console.error('PDF build error:', err);
    statusEl.textContent = `Error: ${err.message || 'failed to build PDF'}`;
  }
}

// Convert any image data URL (webp/gif/etc) to PNG bytes via canvas
function convertImageToPng(dataUrl) {
  return new Promise((res, rej)=>{
    const im = new Image();
    im.onload = ()=>{
      const cv = document.createElement('canvas');
      cv.width = im.naturalWidth; cv.height = im.naturalHeight;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,0,cv.width,cv.height);
      ctx.drawImage(im,0,0);
      cv.toBlob(async b=>{
        const ab = await b.arrayBuffer();
        res(new Uint8Array(ab));
      }, 'image/png');
    };
    im.onerror = rej;
    im.src = dataUrl;
  });
}

function loadPdfDropdown(){
  const sel=document.getElementById('pdf-removal');
  if(!sel) return;
  const keep = sel.value;
  sel.innerHTML=`<option value="">No removal selected</option>`+
    DB.filter(r=>!HIST_STATUSES.includes(r.status)).map(r=>`<option value="${r.id}">${r.name} -- ${r.oid||r.asin}</option>`).join('');
  if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
  sel.onchange = pdfClaimChanged;
}
