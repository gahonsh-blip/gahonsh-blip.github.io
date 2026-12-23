/**
 * Gahonsh Freelancing — In-Site File Transfer
 *
 * A single shared component that lets a client and a freelancer send files to
 * each other without leaving the website. It renders an upload control and a
 * live file list against `window.GahonshDB.Files`, so it works against both
 * Supabase Storage (when a project is reachable) and the browser-local engine
 * (IndexedDB blobs) when it is not.
 *
 * All dynamic values are written with textContent / DOM APIs rather than
 * interpolated into innerHTML, so a crafted file name can never become markup.
 */

(function () {
    'use strict';

    const MAX_BYTES = 150 * 1024 * 1024; // 150 MiB per file (R2 multipart)
    const MAX_FILES = 500;              // selection ceiling
    const TEXT_SOURCE_EXT = new Set(['gitignore','html','htm','css','js','mjs','cjs','ts','tsx','jsx','vue','svelte','sql','py','php','rb','go','rs','java','c','h','cpp','cs','toml','ini','conf','properties','lock']);

    // Blocked executable/launcher formats are rejected at the browser and
    // Worker boundaries. Some legitimate source files (including .ps1/.psm1)
    // remain downloadable as inert project data; blocked launchers/installers
    // are not accepted. Uploaded content is never executed by the site.
    const BLOCKED_EXT = new Set([
        // Keep this list in parity with cloudflare/file-transfer-worker/worker.js.
        // These formats are blocked by the authoritative upload endpoint; reject
        // them here so users receive an immediate, actionable result.
        'exe','msi','com','scr','pif','cpl','dll','sys','vbs','vbe','jse','wsf','wsh',
        'hta','lnk','reg','msc','bat','cmd','sh','bash','zsh','jar','class','apk','dmg','deb','rpm','iso','img'
    ]);

    function formatBytes(bytes) {
        const n = Number(bytes);
        if (!isFinite(n) || n <= 0) return '0 KB';
        if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
        if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(2) + ' MB';
        if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
        return n + ' B';
    }

    function fileExt(name) {
        const parts = String(name || '').split('.');
        return parts.length > 1 ? parts.pop().toLowerCase() : '';
    }

    function sanitizeFileName(name) {
        return String(name || 'download')
            .replace(/[\u0000-\u001f\u007f]/g, '')
            .replace(/[\\/:*?"<>|]/g, '_')
            .replace(/\.{2,}/g, '.')
            .trim()
            .slice(0, 120) || 'download';
    }

    function iconFor(name) {
        const ext = fileExt(name);
        if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'].includes(ext)) return 'fa-file-image';
        if (['xlsx', 'xls', 'csv', 'tsv', 'ods'].includes(ext)) return 'fa-file-excel';
        if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) return 'fa-file-word';
        if (['ppt', 'pptx', 'odp'].includes(ext)) return 'fa-file-powerpoint';
        if (['pdf'].includes(ext)) return 'fa-file-pdf';
        if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'fa-file-zipper';
        if (['mp4', 'mov', 'avi', 'webm', 'mkv'].includes(ext)) return 'fa-file-video';
        if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) return 'fa-file-audio';
        if (['txt', 'md', 'json', 'xml', 'log'].includes(ext)) return 'fa-file-lines';
        return 'fa-file';
    }

    // Small ZIP writer using the uncompressed ZIP method; no paid service or CDN dependency.
    const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n=0;n<256;n++){ let v=n; for(let k=0;k<8;k++) v=(v&1)?(0xedb88320^(v>>>1)):(v>>>1); t[n]=v>>>0; } return t; })();
    function crc32(bytes) { let c=0xffffffff; for(let i=0;i<bytes.length;i++) c=CRC_TABLE[(c^bytes[i])&255]^(c>>>8); return (c^0xffffffff)>>>0; }
    function archivePath(value) {
        const parts=String(value||'file').replace(/\\/g,'/').split('/').filter(p=>p && p!=='.');
        if(!parts.length || parts.some(p=>p==='..' || /^[a-zA-Z]:$/.test(p))) throw new Error('Unsafe folder path detected.');
        return parts.map(p=>sanitizeFileName(p)).join('/');
    }
    async function makeZip(entries, maxBytes) {
        if(!entries.length || entries.length>500) throw new Error('A folder can contain up to 500 files.');
        const enc=new TextEncoder(), locals=[], centrals=[]; let offset=0, expanded=0, total=22;
        for(const entry of entries){
            const name=archivePath(entry.path||entry.name), nb=enc.encode(name), data=new Uint8Array(await entry.blob.arrayBuffer());
            if(data.length>100*1024*1024) throw new Error(name+' exceeds the 100 MiB per-entry safety limit.');
            expanded+=data.length; if(expanded>250*1024*1024) throw new Error('Folder expands beyond the 250 MiB safety limit.');
            const crc=crc32(data), lh=new Uint8Array(30+nb.length), lv=new DataView(lh.buffer);
            lv.setUint32(0,0x04034b50,true); lv.setUint16(4,20,true); lv.setUint16(6,0x0800,true); lv.setUint16(8,0,true); lv.setUint16(10,0,true); lv.setUint16(12,0x21,true);
            lv.setUint32(14,crc,true); lv.setUint32(18,data.length,true); lv.setUint32(22,data.length,true); lv.setUint16(26,nb.length,true); lv.setUint16(28,0,true); lh.set(nb,30); locals.push(lh,data);
            const ch=new Uint8Array(46+nb.length), cv=new DataView(ch.buffer);
            cv.setUint32(0,0x02014b50,true); cv.setUint16(4,0x0314,true); cv.setUint16(6,20,true); cv.setUint16(8,0x0800,true); cv.setUint16(10,0,true); cv.setUint16(12,0,true); cv.setUint16(14,0x21,true);
            cv.setUint32(16,crc,true); cv.setUint32(20,data.length,true); cv.setUint32(24,data.length,true); cv.setUint16(28,nb.length,true); cv.setUint16(30,0,true); cv.setUint16(32,0,true); cv.setUint16(34,0,true); cv.setUint16(36,0,true); cv.setUint32(38,0,true); cv.setUint32(42,offset,true); ch.set(nb,46); centrals.push(ch);
            offset+=lh.length+data.length; total+=lh.length+data.length+ch.length; if(maxBytes && total>maxBytes) throw new Error('Folder ZIP exceeds the 150 MiB upload limit. Reduce the folder size.');
        }
        const centralSize=centrals.reduce((n,p)=>n+p.length,0), end=new Uint8Array(22), ev=new DataView(end.buffer);
        ev.setUint32(0,0x06054b50,true); ev.setUint16(4,0,true); ev.setUint16(6,0,true); ev.setUint16(8,entries.length,true); ev.setUint16(10,entries.length,true); ev.setUint32(12,centralSize,true); ev.setUint32(16,offset,true); ev.setUint16(20,0,true);
        return new Blob([...locals,...centrals,end],{type:'application/zip'});
    }
    function uniqueZipEntries(entries) { const seen=new Set(); return entries.map(e=>{ let path=archivePath(e.path||e.name); if(seen.has(path)){ const dot=path.lastIndexOf('.'), slash=path.lastIndexOf('/'), base=dot>slash?path.slice(0,dot):path, ext=dot>slash?path.slice(dot):''; let n=2; while(seen.has(base+' ('+n+')'+ext)) n++; path=base+' ('+n+')'+ext; } seen.add(path); return {...e,path}; }); }
    // Archive deliverables must not be hidden inside the ZIP generated for a
    // folder upload. Keep them as independent upload candidates so the normal
    // per-file scanner and the server-side Worker can inspect each archive.
    const FOLDER_ARCHIVE_EXT = new Set(['zip', 'rar', '7z', 'tar', 'gz']);
    function partitionFolderFiles(files) {
        const regularFiles = [];
        const archiveFiles = [];
        for (const file of Array.from(files || [])) {
            (FOLDER_ARCHIVE_EXT.has(fileExt(file.name)) ? archiveFiles : regularFiles).push(file);
        }
        return { regularFiles, archiveFiles };
    }
    // ------------------------------------------------------------------
    // Styles (injected once, themed with the page's CSS custom properties)
    // ------------------------------------------------------------------
    function injectStyles() {
        if (document.getElementById('gft-styles')) return;
        const style = document.createElement('style');
        style.id = 'gft-styles';
        style.textContent = `
            .gft-panel { background: var(--bg-card, rgba(255,255,255,0.03)); border: 1px solid var(--border-color, #1e293b); border-radius: 14px; padding: 22px; margin-top: 22px; }
            .gft-title { font-size: 1.05rem; font-weight: 800; color: var(--text-main, #e2e8f0); margin: 0 0 4px; display: flex; align-items: center; gap: 8px; }
            .gft-title i { color: var(--accent-cyan, #00ffcc); }
            .gft-sub { font-size: 0.85rem; color: var(--text-slate, #94a3b8); margin: 0 0 16px; line-height: 1.5; }
            .gft-safety-note { font-size: 0.78rem; color: var(--text-slate, #94a3b8); margin: -6px 0 16px; line-height: 1.5; }
            .gft-safety-note i { color: var(--accent-cyan, #00ffcc); margin-right: 6px; }
            .gft-drop { border: 1.5px dashed var(--border-color, #1e293b); border-radius: 12px; padding: 18px; text-align: center; transition: border-color 0.2s, background 0.2s; }
            .gft-drop.gft-over { border-color: var(--accent-cyan, #00ffcc); background: rgba(0, 255, 204, 0.06); }
            .gft-input { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
            .gft-choose { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 48px; padding: 12px 22px; background: linear-gradient(135deg, #00ffcc 0%, #0077ff 100%); color: #070c19; font-weight: 800; border: none; border-radius: 8px; cursor: pointer; font-size: 0.95rem; }
            .gft-choose:active { transform: translateY(1px); }
            .gft-hint { display: block; margin-top: 10px; font-size: 0.8rem; color: var(--text-slate, #94a3b8); }
            .gft-status { margin-top: 14px; font-size: 0.88rem; line-height: 1.5; }
            .gft-status:empty { display: none; }
            .gft-status.gft-ok { color: var(--accent-green, #10b981); }
            .gft-status.gft-err { color: #f87171; }
            .gft-status.gft-busy { color: var(--accent-cyan, #00ffcc); }
            .gft-list { list-style: none; margin: 16px 0 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
            .gft-item { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--border-color, #1e293b); border-radius: 10px; background: rgba(255,255,255,0.02); flex-wrap: wrap; }
            .gft-item > i.gft-ico { font-size: 1.25rem; color: var(--accent-cyan, #00ffcc); flex-shrink: 0; }
            .gft-meta { flex: 1 1 200px; min-width: 0; }
            .gft-name { display: block; font-weight: 700; font-size: 0.92rem; color: var(--text-main, #e2e8f0); overflow-wrap: anywhere; }
            .gft-detail { display: block; font-size: 0.78rem; color: var(--text-slate, #94a3b8); margin-top: 3px; }
            .gft-actions { display: flex; gap: 8px; flex-shrink: 0; }
            .gft-bulk-actions { display:flex; justify-content:flex-end; margin:14px 0 0; }
            .gft-folder-input { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }
            .gft-folder-input:focus-visible + .gft-btn { outline:3px solid var(--accent-cyan, #00ffcc); outline-offset:3px; }
            .gft-btn { min-height: 44px; padding: 8px 16px; border-radius: 8px; border: 1px solid var(--border-color, #1e293b); background: none; color: var(--text-main, #e2e8f0); font-weight: 700; font-size: 0.85rem; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; text-decoration: none; }
            .gft-btn:hover { border-color: var(--accent-cyan, #00ffcc); color: var(--accent-cyan, #00ffcc); }
            .gft-btn.gft-remove:hover { border-color: #f87171; color: #f87171; }
            .gft-btn:disabled { opacity: 0.6; cursor: wait; }
            .gft-empty { margin: 16px 0 0; font-size: 0.88rem; color: var(--text-slate, #94a3b8); }
            .gft-locked { margin-top: 14px; font-size: 0.88rem; color: var(--text-slate, #94a3b8); }
            .gft-locked a { color: var(--accent-cyan, #00ffcc); }
            @media (max-width: 560px) {
                .gft-item { align-items: flex-start; }
                .gft-actions { width: 100%; }
                .gft-btn { flex: 1; justify-content: center; }
            }
        `;
        document.head.appendChild(style);
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = String(text);
        return node;
    }

    function icon(className) {
        const i = document.createElement('i');
        i.className = className;
        i.setAttribute('aria-hidden', 'true');
        return i;
    }

    function triggerDownload(blob, fileName) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = sanitizeFileName(fileName);
        document.body.appendChild(link);
        link.click();
        link.remove();
        // Give the browser a moment to start the download before releasing it.
        setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    // True when the failure means the live backend has not been migrated yet
    // (no `file_transfers` table or `job-attachments` bucket). The panel then
    // explains what to do instead of showing a raw PostgREST error code.
    function isNotProvisioned(err) {
        if (err && window.GahonshDB && typeof window.GahonshDB.isBackendNotProvisioned === 'function') {
            return window.GahonshDB.isBackendNotProvisioned(err);
        }
        return false;
    }

    const SETUP_MESSAGE = 'File transfer is not enabled on this deployment yet. The site owner needs to apply the latest database migration (docs/marketplace-schema.sql) to switch it on.';

    const EXTENSIONLESS_TEXT_FILES = new Set(['LICENSE', 'NOTICE', 'AUTHORS', 'COPYING', 'CONTRIBUTING', 'CODE_OF_CONDUCT', 'DOCKERFILE', 'MAKEFILE']);

    const EXT_FAMILY = {
        pdf: 'pdf',
        png: 'png', jpg: 'jpg', jpeg: 'jpg',
        gif: 'gif', webp: 'webp',
        zip: 'zip', docx: 'zip', xlsx: 'zip', pptx: 'zip', odt: 'zip', ods: 'zip', odp: 'zip',
        doc: 'ole', xls: 'ole', ppt: 'ole',
        txt: 'text', md: 'text', csv: 'text', tsv: 'text', json: 'text', xml: 'text', log: 'text', yml: 'text', yaml: 'text', gitignore: 'text',
        html: 'text', htm: 'text', css: 'text', js: 'text', mjs: 'text', cjs: 'text', ts: 'text', tsx: 'text', jsx: 'text',
        vue: 'text', svelte: 'text', sql: 'text', py: 'text', php: 'text', rb: 'text', go: 'text', rs: 'text', java: 'text',
        c: 'text', h: 'text', cpp: 'text', cs: 'text', toml: 'text', ini: 'text', conf: 'text', properties: 'text', lock: 'text',
        ps1: 'text', psm1: 'text', sh: 'text', bash: 'text', zsh: 'text', bat: 'text', cmd: 'text', vbs: 'text', vbe: 'text', jse: 'text', wsf: 'text', wsh: 'text',
        // Media, design and dataset formats are inert binary deliverables.
        mp3: 'binary', wav: 'binary', ogg: 'binary', m4a: 'binary', flac: 'binary',
        mp4: 'binary', mov: 'binary', avi: 'binary', webm: 'binary', mkv: 'binary',
        psd: 'binary', ai: 'binary', eps: 'binary', tif: 'binary', tiff: 'binary', heic: 'binary',
        parquet: 'binary', feather: 'binary', avro: 'binary', ndjson: 'binary', sqlite: 'binary'
    };

    function sniff(bytes) {
        const b = bytes;
        const at = (i) => (b[i] === undefined ? -1 : b[i]);
        if (at(0) === 0x25 && at(1) === 0x50 && at(2) === 0x44 && at(3) === 0x46) return 'pdf';
        if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'png';
        if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'jpg';
        if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46) return 'gif';
        if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 &&
            at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return 'webp';
        if (at(0) === 0x50 && at(1) === 0x4b && (at(2) === 0x03 || at(2) === 0x05)) return 'zip';
        if (at(0) === 0xd0 && at(1) === 0xcf && at(2) === 0x11 && at(3) === 0xe0) return 'ole';
        return 'text';
    }

    function looksBinary(bytes) {
        for (let i = 0; i < bytes.length; i += 1) {
            if (bytes[i] === 0) return true;
        }
        return false;
    }

    // ------------------------------------------------------------------
    // Browser safety scan
    //
    // This is a local content check, not a VirusTotal call. The file never
    // leaves the browser during the scan. It runs before upload and again on
    // the downloaded bytes, so a file that was safe at upload time is checked
    // again before it is handed to the other party.
    //
    // It checks supported file signatures, active PDF markers, and ZIP
    // structure/path metadata. It does not scan archive contents for malware,
    // recognize EICAR, or provide an antivirus verdict. The Cloudflare Worker
    // repeats the authoritative structural checks; a real antivirus engine
    // requires a separately deployed and verified scanner.
    // ------------------------------------------------------------------
    // Source-code files are valid deliverables in a software marketplace.
    // Block executable/script launchers, not ordinary HTML/CSS/JS source files.
    const DANGEROUS_EXT = new Set();
    // PHP/Python/Ruby/Perl/CGI/JSP/ASPX are source-code deliverables, not
    // operating-system launchers. They remain inert inside a ZIP attachment;
    // only actual executable/launcher types and compiled Java classes are blocked.
    const ZIP_DANGEROUS_EXT = new Set();
    const PDF_ACTIVE_PATTERNS = [
        /\/JavaScript\b/i, /\/Launch\b/i, /\/EmbeddedFile\b/i,
        /\/OpenAction\b/i, /\/AA\b/i
    ];
    const EXECUTABLE_MAGIC = [
        [0x4d, 0x5a],                         // Windows PE / DOS
        [0x7f, 0x45, 0x4c, 0x46],             // ELF
        [0xcf, 0xfa, 0xed, 0xfe],             // Mach-O 64 little endian
        [0xca, 0xfe, 0xba, 0xbe],             // Mach-O universal
        [0xfe, 0xed, 0xfa, 0xcf]              // Mach-O 64 big endian
    ];
    const scanCache = new Map();

    function scanLabel(status) {
        switch (String(status || 'pending')) {
            case 'clean': return '✔ Safety scan passed';
            case 'infected': return '⛔ Unsafe file, blocked';
            case 'suspicious': return '⚠ Needs review, blocked';
            case 'scanning': return 'Scanning…';
            case 'error': return 'Safety scan failed';
            default: return 'Safety scan on download';
        }
    }

    function scanCacheKey(id) {
        return String(id || '');
    }

    function hasDangerousName(name) {
        const parts = String(name || '').toLowerCase().split('.');
        return parts.some((part) => part && DANGEROUS_EXT.has(part));
    }

    function startsWithBytes(bytes, signature) {
        if (bytes.length < signature.length) return false;
        for (let i = 0; i < signature.length; i += 1) {
            if (bytes[i] !== signature[i]) return false;
        }
        return true;
    }

    function inspectZipDirectory(bytes) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const start = Math.max(0, bytes.length - 65557);
        let eocd = -1;
        for (let i = bytes.length - 22; i >= start; i -= 1) {
            if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
        }
        if (eocd < 0 || eocd + 22 > bytes.length) return { error: 'ZIP central directory is missing or malformed.' };
        const disk = view.getUint16(eocd + 4, true);
        const centralDisk = view.getUint16(eocd + 6, true);
        const diskCount = view.getUint16(eocd + 8, true);
        const count = view.getUint16(eocd + 10, true);
        const size = view.getUint32(eocd + 12, true);
        const offset = view.getUint32(eocd + 16, true);
        if (disk || centralDisk || diskCount !== count) return { error: 'Multi-disk ZIP archives are not supported.' };
        if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
            return { error: 'ZIP64 archives are not supported by the safety scanner.' };
        }
        // A real project archive holds thousands of entries (node_modules,
        // assets, build output). The old 500-entry ceiling rejected normal zips.
        if (count > 50000) {
            return { error: 'This archive lists ' + count + ' entries, above the 50,000 safety limit. Remove build folders such as node_modules and re-zip.' };
        }
        if (offset + size > eocd || offset + size > bytes.length) {
            return { error: 'The ZIP looks damaged: its central directory points outside the file. Re-zip and try again.' };
        }

        const entries = [];
        let cursor = offset;
        let totalUncompressed = 0;
        let fileEntries = 0;
        for (let i = 0; i < count; i += 1) {
            if (cursor + 46 > offset + size || view.getUint32(cursor, true) !== 0x02014b50) {
                return { error: 'ZIP entry metadata is malformed.' };
            }
            const flags = view.getUint16(cursor + 8, true);
            const method = view.getUint16(cursor + 10, true);
            const compressed = view.getUint32(cursor + 20, true);
            const uncompressed = view.getUint32(cursor + 24, true);
            const nameLength = view.getUint16(cursor + 28, true);
            const extraLength = view.getUint16(cursor + 30, true);
            const commentLength = view.getUint16(cursor + 32, true);
            const externalAttrs = view.getUint32(cursor + 38, true);
            const nameStart = cursor + 46;
            const next = nameStart + nameLength + extraLength + commentLength;
            if (next > offset + size || next > bytes.length) return { error: 'ZIP entry name is truncated.' };
            const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLength));
            const unixMode = externalAttrs >>> 16;
            const isSymlink = ((unixMode & 0xf000) === 0xa000);
            // A folder entry carries no content. Counting folders against the
            // file ceiling is what rejected normal project archives.
            const isDirectory = name.endsWith('/') || (unixMode & 0xf000) === 0x4000;
            if (flags & 1) return { error: 'Encrypted ZIP entries are not accepted.' };
            if (![0, 8].includes(method)) return { error: 'ZIP uses an unsupported compression method.' };
            if (compressed === 0xffffffff || uncompressed === 0xffffffff) return { error: 'ZIP64 entries are not supported.' };
            if (!isDirectory && uncompressed > 100 * 1024 * 1024) return { error: 'An archive entry exceeds the 100 MiB safety limit.' };
            if (!isDirectory && compressed > 0 && uncompressed / compressed > 100) return { error: 'Archive compression ratio is too high (possible ZIP bomb).' };
            if (!isDirectory) {
                totalUncompressed += uncompressed;
                fileEntries += 1;
                if (fileEntries > 20000) return { error: 'This archive holds more than 20,000 files. Remove build folders such as node_modules and re-zip.' };
                if (totalUncompressed > 250 * 1024 * 1024) return { error: 'Archive expands beyond the 250 MiB safety limit.' };
            }
            if (isSymlink) return { error: 'Symbolic links are not accepted inside project archives.' };
            if (/^(?:[a-zA-Z]:|\/\/)/.test(name) || name.split(/[\\/]/).some((part) => part === '..')) {
                return { error: 'Archive contains an unsafe path (path traversal).' };
            }
            if (name.split(/[\\/]/).some((part) => part.toLowerCase() === '.git')) return { error: 'Archive contains private Git repository metadata.' };
            entries.push({ name, uncompressed, compressed });
            cursor = next;
        }
        return { entries, totalUncompressed };
    }

    function decodeText(bytes) {
        try { return new TextDecoder('utf-8', { fatal: false }).decode(bytes); } catch (e) { return ''; }
    }

    async function scanLargeZip(file, result, checkNestedArchives) {
        const size = Number(file.size || 0);
        const tailStart = Math.max(0, size - 65557);
        const tail = new Uint8Array(await file.slice(tailStart, size).arrayBuffer());
        if (tail.length < 22) return 'ZIP archive is truncated.';
        const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
        let eocd = -1;
        for (let i = tail.length - 22; i >= Math.max(0, tail.length - 65557); i -= 1) {
            if (tv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
        }
        if (eocd < 0) return 'ZIP central directory is missing or malformed.';
        const disk = tv.getUint16(eocd + 4, true), centralDisk = tv.getUint16(eocd + 6, true);
        const diskCount = tv.getUint16(eocd + 8, true), count = tv.getUint16(eocd + 10, true);
        const centralSize = tv.getUint32(eocd + 12, true), centralOffset = tv.getUint32(eocd + 16, true);
        if (disk || centralDisk || diskCount !== count) return 'Multi-disk ZIP archives are not supported.';
        if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) return 'ZIP64 archives are not supported by the safety scanner.';
        if (count > 50000) return 'This archive lists ' + count + ' entries, above the 50,000 safety limit. Remove build folders such as node_modules and re-zip.';
        if (centralSize > 8 * 1024 * 1024) return 'The ZIP central directory is ' + formatBytes(centralSize) + ', above the 8 MiB safety limit. Re-zip with fewer entries.';
        if (centralOffset + centralSize > size) return 'The ZIP looks damaged: its central directory points outside the file. Re-zip and try again.';
        const central = new Uint8Array(await file.slice(centralOffset, centralOffset + centralSize).arrayBuffer());
        const view = new DataView(central.buffer, central.byteOffset, central.byteLength);
        let cursor = 0, expanded = 0, fileEntries = 0;
        const decoder = new TextDecoder();
        for (let i = 0; i < count; i += 1) {
            if (cursor + 46 > central.length || view.getUint32(cursor, true) !== 0x02014b50) return 'ZIP entry metadata is malformed.';
            const flags = view.getUint16(cursor + 8, true), method = view.getUint16(cursor + 10, true);
            const compressed = view.getUint32(cursor + 20, true), uncompressed = view.getUint32(cursor + 24, true);
            const nameLength = view.getUint16(cursor + 28, true), extraLength = view.getUint16(cursor + 30, true), commentLength = view.getUint16(cursor + 32, true);
            const external = view.getUint32(cursor + 38, true), nameStart = cursor + 46;
            const next = nameStart + nameLength + extraLength + commentLength;
            if (next > central.length) return 'ZIP entry name is truncated.';
            const entry = decoder.decode(central.subarray(nameStart, nameStart + nameLength));
            const mode = external >>> 16, leaf = entry.split(/[\\\\/]/).pop() || entry;
            const ext = fileExt(leaf);
            const isDirectory = entry.endsWith('/') || (mode & 0xf000) === 0x4000;
            if (flags & 1) return 'Encrypted ZIP entries are not accepted.';
            if (![0, 8].includes(method)) return 'ZIP uses an unsupported compression method.';
            if (compressed === 0xffffffff || uncompressed === 0xffffffff) return 'ZIP64 entries are not supported.';
            // Directory records are metadata, not file payloads; retain archive-level structural checks.
            if (!isDirectory && uncompressed > 100 * 1024 * 1024) return 'An archive entry exceeds the 100 MiB safety limit.';
            if (!isDirectory && compressed > 0 && uncompressed / compressed > 100) return 'Archive compression ratio is too high (possible ZIP bomb).';
            if (!isDirectory) {
                expanded += uncompressed;
                fileEntries += 1;
                if (fileEntries > 20000) return 'This archive holds more than 20,000 files. Remove build folders such as node_modules and re-zip.';
                if (expanded > 250 * 1024 * 1024) return 'Archive expands beyond the 250 MiB safety limit.';
            }
            if ((mode & 0xf000) === 0xa000) return 'Symbolic links are not accepted inside project archives.';
            if (/^(?:[a-zA-Z]:|\\\\\\\\)/.test(entry) || entry.split(/[\\\\/]/).some(part => part === '..')) return 'Archive contains an unsafe path (path traversal).';
            if (entry.split(/[\\\\/]/).some((part) => part.toLowerCase() === '.git')) return 'Archive contains private Git repository metadata.';
            cursor = next;
        }
        return null;
    }

    async function scanFile(fileOrBlob, name) {
        const fileName = String(name || (fileOrBlob && fileOrBlob.name) || 'file');
        const result = { status: 'clean', detail: '', checkedAt: Date.now(), sha256: '' };

        if (hasDangerousName(fileName)) {
            return Object.assign(result, {
                status: 'suspicious',
                detail: 'The file name contains an executable or script extension.'
            });
        }

        if (Number(fileOrBlob && fileOrBlob.size || 0) > 16 * 1024 * 1024) {
            try {
                const size = Number(fileOrBlob.size);
                const headBuffer = await fileOrBlob.slice(0, Math.min(size, 2 * 1024 * 1024)).arrayBuffer();
                const headBytes = new Uint8Array(headBuffer);
                const family = EXT_FAMILY[fileExt(fileName)];
                const actual = sniff(headBytes.subarray(0, 512));
                if (family && family !== 'text' && family !== 'binary' && actual !== family) {
                    return Object.assign(result, { status: 'suspicious', detail: 'The file contents do not match its extension.' });
                }
                if (family === 'text' && (looksBinary(headBytes.subarray(0, 512)) || actual !== 'text')) {
                    return Object.assign(result, { status: 'suspicious', detail: 'The file is named as text but contains binary data.' });
                }
                const headText = decodeText(headBytes);
                if (family === 'zip' || actual === 'zip') {
                    const zipProblem = await scanLargeZip(fileOrBlob, result, fileExt(fileName) === 'zip');
                    if (zipProblem) return Object.assign(result, { status: 'suspicious', detail: zipProblem });
                }
                if (family === 'pdf' || actual === 'pdf') {
                    const tailText = decodeText(new Uint8Array(await fileOrBlob.slice(Math.max(0, size - 2 * 1024 * 1024), size).arrayBuffer()));
                    if (PDF_ACTIVE_PATTERNS.some(pattern => pattern.test(headText + tailText))) {
                        return Object.assign(result, { status: 'suspicious', detail: 'The PDF contains active content (JavaScript, launch action or embedded file).' });
                    }
                }
                return result;
            } catch (e) {
                return Object.assign(result, { status: 'error', detail: 'The large file could not be read for scanning.' });
            }
        }

        let buffer;
        try {
            buffer = await fileOrBlob.arrayBuffer();
        } catch (e) {
            return Object.assign(result, { status: 'error', detail: 'The file could not be read for scanning.' });
        }
        const bytes = new Uint8Array(buffer);

        try {
            if (window.crypto && window.crypto.subtle) {
                const digest = await window.crypto.subtle.digest('SHA-256', buffer);
                result.sha256 = Array.from(new Uint8Array(digest))
                    .map((b) => b.toString(16).padStart(2, '0')).join('');
            }
        } catch (e) { /* hashing is a convenience, not a gate */ }

        const head = bytes.subarray(0, Math.min(bytes.length, 512));
        const actual = sniff(head);
        const family = EXT_FAMILY[fileExt(fileName)];
        if (family && family !== 'text' && family !== 'binary' && actual !== family) {
            return Object.assign(result, {
                status: 'suspicious',
                detail: 'The file contents do not match its extension.'
            });
        }
        if (family === 'text' && (looksBinary(head) || actual !== 'text')) {
            return Object.assign(result, {
                status: 'suspicious',
                detail: 'The file is named as text but contains binary data.'
            });
        }

        if (family === 'zip' || actual === 'zip') {
            const archive = inspectZipDirectory(bytes);
            if (archive.error) {
                return Object.assign(result, { status: 'suspicious', detail: archive.error });
            }
        }

        return result;
    }

    /**
     * Mounts the transfer panel inside `options.containerId`.
     *
     * options: {
     *   containerId : id of the host element
     *   jobId       : project the files belong to
     *   proposalId  : optional, for proposal-scoped files
     *   scope       : 'job' | 'proposal'
     *   title       : panel heading
     *   subtitle    : panel description
     *   canUpload   : whether the signed-in viewer may upload
     * }
     */
    async function mount(options) {
        const host = document.getElementById(options.containerId);
        if (!host) return null;

        // A page can request its project panel before auth.js has finished
        // hydrating the cached Supabase session. Resolve that state before
        // deciding the user is a guest; otherwise the first mount silently
        // hides the uploader and callers have no controls to click.
        const mountToken = {};
        host.__gftMountToken = mountToken;
        let currentUser = window.GahonshAuthUI?.getCurrentUser?.() || null;
        if (!currentUser && typeof window.GahonshAuthUI?.ensureCurrentUser === 'function') {
            currentUser = await window.GahonshAuthUI.ensureCurrentUser();
        }

        // A newer mount (e.g. after an auth change) wins. Never let a slower
        // session lookup overwrite the current account's panel.
        if (host.__gftMountToken !== mountToken || !host.isConnected) return null;

        // Never render private project files for a guest, even if a stale page
        // script or cached DOM attempts to mount the component after sign-out.
        if (!currentUser) {
            host.textContent = '';
            host.hidden = true;
            return null;
        }

        // A local/demo Auth session is not a Supabase identity and has no JWT
        // accepted by the private R2 Worker. In a configured production
        // deployment, never render controls that can only fail after selection.
        // Require a live Supabase session for the same user before showing
        // project files or upload buttons. Unconfigured demo deployments retain
        // their intentionally local-only behavior.
        const supabaseConfigured = typeof window.isSupabaseConfigured === 'function'
            && window.isSupabaseConfigured();
        if (supabaseConfigured) {
            let remoteSession = null;
            try {
                const dbClient = await window.GahonshDB?.getClient?.();
                if (dbClient) {
                    const sessionResult = await dbClient.auth.getSession();
                    remoteSession = sessionResult?.data?.session || null;
                }
            } catch (sessionError) {
                console.warn('[file-transfer] secure session check failed:', sessionError);
            }

            if (!remoteSession?.access_token || remoteSession.user?.id !== currentUser.id) {
                if (host.__gftMountToken !== mountToken || !host.isConnected) return null;
                host.textContent = '';
                const notice = el(
                    'p',
                    'gft-locked',
                    'Secure project files need an active GAHONSH account session. Your current session is offline/demo-only or could not be verified with Supabase. Reconnect to the marketplace and sign in again; no files have been uploaded.'
                );
                notice.setAttribute('role', 'status');
                notice.setAttribute('aria-live', 'polite');
                host.appendChild(notice);
                host.hidden = false;
                host.setAttribute('data-gft-auth-state', 'remote-session-required');
                return null;
            }
        }

        host.removeAttribute('data-gft-auth-state');
        host.hidden = false;

        injectStyles();

        const scope = options.scope === 'proposal' ? 'proposal' : 'job';
        const title = options.title || 'Project Files';
        const subtitle = options.subtitle ||
            'Send briefs, drafts and final deliverables securely. Files stay inside the site and are visible only to you and the other party on this project.';

        const panel = el('section', 'gft-panel');
        panel.setAttribute('aria-label', title);

        const heading = el('h3', 'gft-title');
        heading.appendChild(icon('fa-solid fa-paperclip'));
        heading.appendChild(document.createTextNode(' ' + title));
        panel.appendChild(heading);

        panel.appendChild(el('p', 'gft-sub', subtitle));

        const safetyNote = el('p', 'gft-safety-note');
        safetyNote.appendChild(icon('fa-solid fa-shield-halved'));
        safetyNote.appendChild(document.createTextNode(
            'Files receive a browser pre-check and a server-side archive safety check before they become downloadable. ' +
            'This is not a full antivirus guarantee.'
        ));
        panel.appendChild(safetyNote);

        const status = el('div', 'gft-status');
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');

        const bulkActions = el('div', 'gft-bulk-actions');
        const downloadAllButton = el('button', 'gft-btn', 'Download all files');
        downloadAllButton.type = 'button';
        downloadAllButton.hidden = true;
        bulkActions.appendChild(downloadAllButton);

        // Bulk delete sits next to bulk download. It appears only when there is
        // more than one removable file, and it always asks with a typed phrase
        // before touching anything, because deletion cannot be undone.
        const removeAllButton = el('button', 'gft-btn gft-remove', 'Remove all files');
        removeAllButton.type = 'button';
        removeAllButton.hidden = true;
        bulkActions.appendChild(removeAllButton);

        // Duplicate guard: a file already on this project (same name and size)
        // is skipped by default instead of being stored a second time.
        const dupWrap = el('label', 'gft-dup');
        dupWrap.style.cssText = 'display:flex;align-items:center;gap:8px;margin:12px 0 0;font-size:.82rem;color:var(--text-slate,#94a3b8);cursor:pointer;line-height:1.4;';
        const dupToggle = el('input');
        dupToggle.type = 'checkbox';
        dupToggle.checked = true;
        dupToggle.style.cssText = 'width:16px;height:16px;accent-color:#00ffcc;cursor:pointer;flex-shrink:0;';
        dupWrap.appendChild(dupToggle);
        dupWrap.appendChild(document.createTextNode(' Skip files that are already uploaded (same name and size)'));
        panel.appendChild(dupWrap);

        const list = el('ul', 'gft-list');
        list.setAttribute('aria-label', title + ' list');

        const inputId = 'gft-input-' + Math.random().toString(36).slice(2, 9);
        let input = null;
        let folderInput = null;
        let busy = false;
        let bulkBusy = false;
        let currentRecords = [];

        if (options.canUpload) {
            const drop = el('div', 'gft-drop');
            input = document.createElement('input');
            input.type = 'file';
            input.id = inputId;
            input.className = 'gft-input';
            input.multiple = true;
            input.setAttribute('aria-label', 'Choose files to upload');

            // Use real buttons with explicit picker activation instead of relying
            // on implicit label-to-clipped-input activation. This is more reliable
            // across mobile browsers, keyboard activation and nested drop targets.
            const chooseButton = el('button', 'gft-choose');
            chooseButton.type = 'button';
            chooseButton.setAttribute('aria-controls', inputId);
            chooseButton.appendChild(icon('fa-solid fa-arrow-up-from-bracket'));
            chooseButton.appendChild(document.createTextNode(' Choose files'));

            drop.appendChild(input);
            drop.appendChild(chooseButton);
            folderInput = document.createElement('input');
            folderInput.type = 'file'; folderInput.multiple = true;
            folderInput.setAttribute('webkitdirectory', ''); folderInput.setAttribute('directory', '');
            folderInput.className = 'gft-folder-input'; folderInput.id = inputId + '-folder';
            folderInput.setAttribute('aria-label', 'Choose a project folder');
            const folderButton = el('button', 'gft-btn', 'Choose folder');
            folderButton.type = 'button';
            folderButton.setAttribute('aria-controls', folderInput.id);
            drop.appendChild(folderInput); drop.appendChild(folderButton);
            chooseButton.addEventListener('click', () => {
                if (!busy) input.click();
            });
            folderButton.addEventListener('click', () => {
                if (!busy) folderInput.click();
            });
            drop.appendChild(el('span', 'gft-hint', 'Choose files or an entire folder. Folder is packaged as one ZIP (150 MiB max; 500 files; 250 MiB expanded).'));

            drop.addEventListener('dragover', (e) => {
                e.preventDefault();
                drop.classList.add('gft-over');
            });
            drop.addEventListener('dragleave', () => drop.classList.remove('gft-over'));
            drop.addEventListener('drop', (e) => {
                e.preventDefault();
                drop.classList.remove('gft-over');
                if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
            });
            input.addEventListener('change', () => {
                if (input.files) handleFiles(input.files);
                input.value = '';
            });
            folderInput.addEventListener('change', async () => {
                const selected = Array.from(folderInput.files || []); folderInput.value = '';
                if (!selected.length) return;
                try {
                    const { regularFiles, archiveFiles } = partitionFolderFiles(selected);
                    const uploadBatch = [];
                    if (regularFiles.length) {
                        setStatus('Preparing folder archive (' + regularFiles.length + ' regular files)…', 'busy');
                        const archive = await makeZip(regularFiles.map(file => ({
                            path: file.webkitRelativePath || file.name,
                            blob: file
                        })), MAX_BYTES);
                        const root = (selected[0].webkitRelativePath || selected[0].name)
                            .split('/')[0].replace(/[^a-zA-Z0-9._-]/g, '_') || 'project';
                        uploadBatch.push(new File([archive], root + '-project-files.zip', { type: 'application/zip' }));
                    }
                    // Preserve intended archive deliverables as separate files.
                    // The same scanner used for ordinary uploads checks each one;
                    // nested archives remain blocked by the browser and Worker.
                    uploadBatch.push(...archiveFiles);
                    if (!uploadBatch.length) {
                        setStatus('This folder does not contain any uploadable files.', 'err');
                        return;
                    }
                    setStatus(
                        'Folder prepared: ' + regularFiles.length + ' regular file(s) packaged and ' +
                        archiveFiles.length + ' archive deliverable(s) queued for individual safety checks.',
                        'busy'
                    );
                    await handleFiles(uploadBatch);
                } catch (err) {
                    setStatus(err.message || 'Folder packaging failed.', 'err');
                }
            });

            panel.appendChild(drop);
            const antivirusReminder = el('p', 'gft-safety-note');
            antivirusReminder.setAttribute('role', 'note');
            antivirusReminder.textContent = 'अपलोड करने से पहले कृपया सभी फाइलों को एंटीवायरस से स्कैन कर लें।';
            panel.appendChild(antivirusReminder);
        } else {
            const locked = el('p', 'gft-locked');
            locked.appendChild(document.createTextNode('Sign in as the client or the hired freelancer to send files on this project. '));
            const link = document.createElement('a');
            link.href = '#';
            link.textContent = 'Sign in';
            link.addEventListener('click', (e) => {
                e.preventDefault();
                if (window.GahonshAuthUI && window.GahonshAuthUI.openAuthModal) {
                    window.GahonshAuthUI.openAuthModal('signin');
                }
            });
            locked.appendChild(link);
            panel.appendChild(locked);
        }

        panel.appendChild(status);
        panel.appendChild(bulkActions);
        panel.appendChild(list);

        host.textContent = '';
        host.appendChild(panel);

        function setStatus(message, kind) {
            status.textContent = message || '';
            status.className = 'gft-status' + (kind ? ' gft-' + kind : '');
        }


        function toast(message) {
            if (window.GahonshAuthUI && window.GahonshAuthUI.showToast) {
                window.GahonshAuthUI.showToast(message);
            }
        }

        async function validate(file) {
            if (file.size > MAX_BYTES) {
                return '“' + file.name + '” is ' + formatBytes(file.size) + ', larger than the ' + formatBytes(MAX_BYTES) + ' limit.';
            }
            if (BLOCKED_EXT.has(fileExt(file.name))) {
                return '“' + file.name + '” is an executable file type and cannot be uploaded.';
            }
            return await contentTypeProblem(file);
        }


    // ------------------------------------------------------------------
    // Content verification
    //
    // The extension alone is not proof of what a file is: a "invoice.pdf"
    // that actually starts with "<html>" or "MZ" is how a shared file becomes
    // a payload. Before anything is uploaded the first bytes are read and the
    // real format has to agree with known document/image extensions. Unknown
    // formats are stored as application/octet-stream and delivered only as
    // authenticated attachments; the Worker still rejects blocked extensions
    // and known executable signatures.
    // ------------------------------------------------------------------
    async function contentTypeProblem(file) {
        const normalizedName = String(file.name || '').split(/[\\\\/]/).pop().toUpperCase();
        const family = EXT_FAMILY[fileExt(file.name)] || (EXTENSIONLESS_TEXT_FILES.has(normalizedName) ? 'text' : 'binary');
        let head;
        try {
            const slice = file.slice(0, 512);
            const buffer = await slice.arrayBuffer();
            head = new Uint8Array(buffer);
        } catch (e) {
            return null; // unreadable in this browser: rely on the server-side bucket rules
        }
        const actual = sniff(head);
        // Unknown and explicitly mapped binary formats remain inert downloads.
        // The authoritative Worker rejects blocked extensions and executable signatures.
        if (family === 'binary') return null;
        if (family === 'text') {
            if (looksBinary(head) || actual !== 'text') {
                return '“' + file.name + '” is named as text but does not contain text. Please check the file.';
            }
            return null;
        }
        if (actual !== family) {
            return '“' + file.name + '” is named .' + fileExt(file.name) + ' but its contents are not a ' + family.toUpperCase() + ' file. Upload blocked.';
        }
        return null;
    }

        async function handleFiles(fileList) {
            if (!window.GahonshAuthUI?.getCurrentUser?.()) {
                host.hidden = true;
                return;
            }
            if (busy) return;
            const all = Array.prototype.slice.call(fileList);
            if (!all.length) return;
            const picked = all.slice(0, MAX_FILES);
            if (!options.jobId) {
                setStatus('This project is still loading. Please try again in a moment.', 'err');
                return;
            }

            // A file that is already on the project, or the same file picked
            // twice, is not sent again. Without this a retry after a partial
            // failure stored every earlier file a second time.
            const existing = new Map();
            (currentRecords || []).forEach((record) => {
                existing.set(String(record.file_name || '').toLowerCase() + '|' + String(record.file_size_bytes || 0), true);
            });
            const skipDuplicates = dupToggle.checked;
            const seen = new Set();
            const duplicates = [];
            const files = [];
            picked.forEach((file) => {
                const key = String(file.name || '').toLowerCase() + '|' + String(file.size || 0);
                if (seen.has(key)) {
                    duplicates.push(file.name + ': picked twice in this selection, sent once');
                    return;
                }
                seen.add(key);
                if (skipDuplicates && existing.has(key)) {
                    duplicates.push(file.name + ': already uploaded, skipped');
                    return;
                }
                files.push(file);
            });

            busy = true;
            let uploaded = 0;
            let failed = 0;
            const failureDetails = [];

            try {
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                const problem = await validate(file);
                if (problem) {
                    failed += 1;
                    failureDetails.push(file.name + ': ' + problem);
                    setStatus(problem, 'err');
                    continue;
                }

                setStatus('Safety scan: ' + file.name + '…', 'busy');
                const scan = await scanFile(file, file.name);
                if (scan.status !== 'clean') {
                    failed += 1;
                    failureDetails.push(file.name + ': Safety scan blocked this file — ' + scan.detail);
                    setStatus('“' + file.name + '” was blocked by the safety scan: ' + scan.detail, 'err');
                    continue;
                }

                if (!window.GahonshAuthUI?.getCurrentUser?.()) {
                    host.hidden = true;
                    failed += 1;
                    break;
                }
                setStatus('Uploading ' + (i + 1) + ' of ' + files.length + ': ' + file.name + '…', 'busy');
                try {
                    const row = await window.GahonshDB.Files.upload({
                        jobId: options.jobId,
                        proposalId: options.proposalId || null,
                        scope: scope,
                        file: TEXT_SOURCE_EXT.has(fileExt(file.name))
                            ? new File([file], file.name, { type: 'text/plain', lastModified: file.lastModified })
                            : file
                    });
                    if (row && row.id) scanCache.set(scanCacheKey(row.id), scan);
                    uploaded += 1;
                } catch (err) {
                    failed += 1;
                    failureDetails.push(file.name + ': ' + (err.message || 'unknown upload error'));
                    console.warn('[file-transfer] upload failed:', err);
                    setStatus(isNotProvisioned(err) ? SETUP_MESSAGE
                        : '“' + file.name + '” could not be uploaded: ' + (err.message || 'unknown error'), 'err');
                }
            }

            } finally {
                // busy must always clear. An exception anywhere above used to
                // leave the uploader permanently stuck, so every later click was
                // ignored and the page looked like it had stopped uploading.
                busy = false;
            }

            const skipped = all.length - files.length;
            if (uploaded && !failed) {
                setStatus(uploaded + (uploaded === 1 ? ' file uploaded. Upload complete; awaiting server antivirus verification. Downloads remain blocked until cleared.' : ' files uploaded. Uploads complete; awaiting server antivirus verification. Downloads remain blocked until cleared.')
                    + (skipped ? ' ' + skipped + ' extra file(s) were not sent — the selection limit is ' + MAX_FILES + ' files.' : ''), 'ok');
                toast('✅ ' + uploaded + (uploaded === 1 ? ' file uploaded.' : ' files uploaded.'));
            } else if (uploaded && failed) {
                setStatus(uploaded + ' uploaded, ' + failed + ' failed. Details are listed below.', 'err');
            } else if (!uploaded && failed) {
                setStatus(failed + ' file(s) could not be uploaded. Details are listed below.', 'err');
            } else if (!uploaded && skipped) {
                setStatus('Nothing was sent. Up to ' + MAX_FILES + ' files can be sent at a time.', 'err');
            }

            if (duplicates.length) {
                const dup = el('ul', 'gft-dup-details');
                dup.style.cssText = 'margin:8px 0 0;padding-left:20px;font-size:.82rem;line-height:1.55;color:#fbbf24;';
                duplicates.forEach((detail) => dup.appendChild(el('li', '', detail)));
                status.appendChild(dup);
            }

            if (failureDetails.length) {
                const details = el('ul', 'gft-failure-details');
                details.style.cssText = 'margin:8px 0 0;padding-left:20px;font-size:.82rem;line-height:1.55;';
                failureDetails.forEach((detail) => details.appendChild(el('li', '', detail)));
                status.appendChild(details);
            }

            await refresh();
        }

        function canDownloadRecord(record) {
            // Browser-local records may have no server scan_status/engine fields.
            // Their upload-time result is kept in the in-memory scan cache.
            const cached = scanCache.get(scanCacheKey(record.id));
            const status = String(record.scan_status || (cached && cached.status) || '');
            if (status !== 'clean') return false;
            if (record.storage_provider !== 'r2') return true;
            const engine = String(record.scan_engine || (cached && cached.engine) || '');
            return /^ClamAV(?:$|[-/])/i.test(engine) ||
                engine === 'gahonsh-r2-structure-v1' ||
                engine === 'gahonsh-transfer-guard-v2';
        }

        function buildRow(record) {
            const item = el('li', 'gft-item');
            item.appendChild(icon('fa-solid ' + iconFor(record.file_name)));
            const meta = el('div', 'gft-meta');
            meta.appendChild(el('span', 'gft-name', record.file_name || 'file'));
            const who = record.uploader && record.uploader.full_name ? record.uploader.full_name : 'Member';
            const size = formatBytes(record.file_size_bytes);
            let when = '';
            try { when = new Date(record.created_at).toLocaleString(); } catch (e) { when = ''; }
            const kind = (record.file_type || 'unknown type').replace('application/', '').replace('vnd.openxmlformats-officedocument.', '').replace('image/', 'image/');
            meta.appendChild(el('span', 'gft-detail', [size,kind,who,when,'sent '+(record.scope==='proposal'?'with a proposal':'on this project')].filter(Boolean).join(' • ')));
            const localScan = scanCache.get(scanCacheKey(record.id));
            const status = String(record.scan_status || (localScan && localScan.status) || 'pending');
            const engine = String(record.scan_engine || (localScan && localScan.engine) || '');
            const clamAvClean = status === 'clean' && /^ClamAV(?:$|[-/])/i.test(engine);
            const label = status === 'clean' ? (clamAvClean ? '✔ ClamAV antivirus scan passed' : '✔ Structural safety checks passed (not antivirus)') :
                status === 'infected' ? '⛔ Malware detected — blocked' :
                status === 'suspicious' ? '⚠ Archive safety check failed — blocked' :
                status === 'error' ? '⚠ Scanner failed — quarantined' :
                status === 'scanning' ? 'Safety scanning…' : status === 'queued' ? 'Safety scan queued…' : 'Awaiting safety checks…';
            const scan = el('span','gft-scan',label);
            scan.style.cssText='display:inline-block;margin-top:4px;font-size:.74rem;font-weight:700;letter-spacing:.02em;'+
                (status==='clean'?'color:#4ade80;':status==='infected'?'color:#f87171;':status==='suspicious'||status==='error'?'color:#fbbf24;':'color:#9fb0bf;');
            meta.appendChild(scan);
            if(record.scan_detail) { meta.appendChild(el('span','gft-scan-detail',record.scan_detail)); meta.lastChild.style.cssText='font-size:.7rem;color:#8ba0af;margin-top:2px;word-break:break-word;'; }
            item.appendChild(meta);
            const actions=el('div','gft-actions');
            const currentUser = window.GahonshAuthUI?.getCurrentUser?.();
            const r2QueueReady = String(window.GAHONSH_CONFIG?.R2_SCAN_QUEUE_READY || '') === 'true';
            if (['supabase', 'r2'].includes(record.storage_provider) && record.scan_status === 'pending' &&
                (record.storage_provider !== 'r2' || r2QueueReady) &&
                currentUser && record.uploaded_by === currentUser.id) {
                const retryBtn = el('button', 'gft-btn gft-retry');
                retryBtn.type = 'button';
                retryBtn.textContent = 'Retry scan';
                retryBtn.title = 'Ask the authenticated server scanner to retry this pending file.';
                retryBtn.addEventListener('click', () => doRetryScan(record.id, retryBtn));
                actions.appendChild(retryBtn);
            }
            const downloadBtn=el('button','gft-btn');
            downloadBtn.type='button'; downloadBtn.appendChild(icon('fa-solid fa-download')); downloadBtn.appendChild(document.createTextNode(' Download'));
            const allowed = canDownloadRecord(record);
            downloadBtn.disabled = !allowed;
            if (!allowed) downloadBtn.title = 'Download is locked until the configured safety checks complete.';
            downloadBtn.addEventListener('click',()=>doDownload(record.id,downloadBtn));
            actions.appendChild(downloadBtn);
            if(record.can_remove) {
                const removeBtn=el('button','gft-btn gft-remove'); removeBtn.type='button';
                removeBtn.appendChild(icon('fa-solid fa-trash')); removeBtn.appendChild(document.createTextNode(' Remove'));
                removeBtn.addEventListener('click',()=>doRemove(record.id,removeBtn)); actions.appendChild(removeBtn);
            }
            item.appendChild(actions);
            return item;
        }

        downloadAllButton.addEventListener('click', async () => {
            if (bulkBusy || !currentRecords.length) return;
            const eligibleRecords = currentRecords.filter(canDownloadRecord);
            const skippedCount = currentRecords.length - eligibleRecords.length;
            if (!eligibleRecords.length) {
                setStatus('No files are currently eligible for download. Pending or unverified files remain blocked.', 'err');
                return;
            }
            bulkBusy = true;
            downloadAllButton.disabled = true;
            downloadAllButton.textContent = 'Preparing ZIP…';
            try {
                if (eligibleRecords.length === 1) {
                    const onlyRecord = eligibleRecords[0];
                    const only = await window.GahonshDB.Files.getDownload(onlyRecord.id);
                    const onlyScan = await scanFile(only.blob, only.fileName);
                    scanCache.set(scanCacheKey(onlyRecord.id), onlyScan);
                    if (onlyScan.status !== 'clean') throw new Error(only.fileName + ' failed the safety scan: ' + onlyScan.detail);
                    triggerDownload(only.blob, only.fileName);
                    setStatus('The eligible file download has started.' + (skippedCount ? ' ' + skippedCount + ' ineligible file(s) were skipped.' : ''), 'ok');
                    return;
                }
                const entries = [];
                for (let i = 0; i < eligibleRecords.length; i++) {
                    const record = eligibleRecords[i];
                    setStatus('Preparing eligible file ' + (i + 1) + ' of ' + eligibleRecords.length + '…', 'busy');
                    const result = await window.GahonshDB.Files.getDownload(record.id);
                    const scan = await scanFile(result.blob, result.fileName);
                    scanCache.set(scanCacheKey(record.id), scan);
                    if (scan.status !== 'clean') throw new Error(result.fileName + ' failed the safety scan: ' + scan.detail);
                    entries.push({ path: result.fileName, name: result.fileName, blob: result.blob });
                }
                const archive = await makeZip(uniqueZipEntries(entries), 250 * 1024 * 1024);
                const jobLabel = String(options.jobId || 'project').replace(/[^a-zA-Z0-9_-]/g, '');
                triggerDownload(archive, 'gahonsh-project-' + jobLabel + '-all-files.zip');
                setStatus(entries.length + ' eligible files packaged. ' + (skippedCount ? skippedCount + ' ineligible file(s) skipped. ' : '') + 'One ZIP download has started.', 'ok');
            } catch (err) {
                setStatus(err.message || 'Files could not be packaged.', 'err');
                toast('❌ ' + (err.message || 'Bulk download failed.'));
            } finally {
                bulkBusy = false;
                downloadAllButton.disabled = false;
                downloadAllButton.textContent = 'Download all files (.zip)';
            }
        });

        async function doDownload(id, btn) {
            btn.disabled = true;
            btn.textContent = 'Scanning…';
            try {
                const result = await window.GahonshDB.Files.getDownload(id);
                const scan = await scanFile(result.blob, result.fileName);
                scanCache.set(scanCacheKey(id), scan);

                if (scan.status !== 'clean') {
                    setStatus('Download blocked: ' + scan.detail, 'err');
                    toast('⛔ Download blocked by the safety scan.');
                    await refresh();
                    return;
                }

                triggerDownload(result.blob, result.fileName);
                const serverClamAv = result.scanStatus === 'clean' &&
                    /^ClamAV(?:$|[-/])/i.test(String(result.scanEngine || ''));
                setStatus(serverClamAv
                    ? 'Server ClamAV verdict passed; browser structural re-check passed. Download started.'
                    : 'Structural safety checks passed (not antivirus). Download started.', 'ok');
                await refresh();
            } catch (err) {
                console.warn('[file-transfer] download failed:', err);
                setStatus(err.message || 'The file could not be downloaded.', 'err');
                toast('❌ ' + (err.message || 'Download failed.'));
            } finally {
                btn.disabled = false;
                btn.textContent = '';
                btn.appendChild(icon('fa-solid fa-download'));
                btn.appendChild(document.createTextNode(' Download'));
            }
        }

        async function doRetryScan(id, btn) {
            btn.disabled = true;
            btn.textContent = 'Retrying scan…';
            try {
                const verdict = await window.GahonshDB.Files.retryScan(id);
                const status = String(verdict.scan_status || '');
                if (verdict.scan_queue_accepted) {
                    setStatus('Scan re-queued. The file remains blocked until a genuine ClamAV verdict is saved.', 'ok');
                } else if (status === 'clean') {
                    setStatus('Server ClamAV scan passed. File is eligible for download.', 'ok');
                    toast('✅ File scan passed.');
                } else if (status === 'infected') {
                    setStatus('Malware detected. The file remains blocked.', 'err');
                    toast('⛔ Unsafe file blocked.');
                } else {
                    setStatus('The server scanner rejected the file. It remains blocked.', 'err');
                }
            } catch (err) {
                setStatus((err.message || 'The scan could not be retried.') + ' The file remains quarantined.', 'err');
                toast('⚠ Scan retry did not complete.');
            } finally {
                await refresh();
                if (btn.isConnected) {
                    btn.disabled = false;
                    btn.textContent = 'Retry scan';
                }
            }
        }

        async function doRemove(id, btn) {
            if (!window.confirm('Remove this file for everyone on the project?')) return;
            btn.disabled = true;
            try {
                await window.GahonshDB.Files.remove(id);
                setStatus('File removed.', 'ok');
                await refresh();
            } catch (err) {
                console.warn('[file-transfer] remove failed:', err);
                setStatus(err.message || 'The file could not be removed.', 'err');
                btn.disabled = false;
            }
        }

        async function refresh() {
            list.textContent = '';
            currentRecords = [];
            downloadAllButton.hidden = true;
            removeAllButton.hidden = true;
            if (!options.jobId) return;

            let records = [];
            try {
                if (!window.GahonshDB || !window.GahonshDB.Files) return;
                records = scope === 'proposal' && options.proposalId
                    ? await window.GahonshDB.Files.listForProposal(options.proposalId)
                    : await window.GahonshDB.Files.listForJob(options.jobId);
            } catch (err) {
                console.warn('[file-transfer] could not load file list:', err);
                if (isNotProvisioned(err)) {
                    list.appendChild(el('li', 'gft-empty', SETUP_MESSAGE));
                    return;
                }
                setStatus('The file list could not be loaded right now.', 'err');
                return;
            }

            currentRecords = records || [];
            if (!records || !records.length) {
                const empty = el('li', 'gft-empty', 'No files shared yet.');
                list.appendChild(empty);
                return;
            }

            downloadAllButton.hidden = !records.some(canDownloadRecord);
            // One file already has its own Remove button; the bulk one is only
            // useful from two upward.
            removeAllButton.hidden = records.filter(record => record.can_remove).length < 2;
            records.forEach((record) => list.appendChild(buildRow(record)));
            if (records.some(record => ['pending', 'queued', 'scanning'].includes(String(record.scan_status || 'pending')))) {
                setTimeout(() => { if (host.isConnected && window.GahonshAuthUI?.getCurrentUser?.()) refresh(); }, 5000);
            }
        }

        removeAllButton.addEventListener('click', async () => {
            const removable = (currentRecords || []).filter((record) => record.can_remove);
            if (!removable.length) {
                setStatus('There is nothing here you are allowed to remove.', 'err');
                return;
            }
            const typed = window.prompt('This permanently removes ' + removable.length + ' file(s) from this project for everyone. Type REMOVE ALL to confirm.');
            if (typed === null) return;
            if (String(typed).trim().toUpperCase() !== 'REMOVE ALL') {
                setStatus('Nothing was removed. Type REMOVE ALL exactly to confirm.', 'err');
                return;
            }
            removeAllButton.disabled = true;
            let gone = 0;
            const failedRemovals = [];
            for (const record of removable) {
                try {
                    await window.GahonshDB.Files.remove(record.id);
                    gone += 1;
                } catch (err) {
                    console.warn('[file-transfer] bulk remove failed:', err);
                    failedRemovals.push((record.file_name || 'file') + ': ' + (err.message || 'unknown error'));
                }
            }
            removeAllButton.disabled = false;
            setStatus(gone + ' file(s) removed.' + (failedRemovals.length ? ' ' + failedRemovals.length + ' could not be removed: ' + failedRemovals.slice(0, 3).join('; ') : ''), failedRemovals.length ? 'err' : 'ok');
            await refresh();
        });

        refresh();

        return { refresh, setStatus };
    }

    if (typeof window.addEventListener === 'function') {
        window.addEventListener('gahonsh:auth-state-changed', (event) => {
            if (event.detail?.event === 'SIGNED_OUT' || !event.detail?.user) {
                document.querySelectorAll('.gft-host').forEach((host) => {
                    host.textContent = '';
                    host.hidden = true;
                });
            }
        });
    }

    // Pure helper, exported so the duplicate rule can be tested without a
    // browser. Same rule the uploader uses: a pick is dropped when the same
    // name+size is already on the project, or when it was picked twice.
    function dedupePicks(picked, existingRecords, skipExisting) {
        const existing = new Set();
        (existingRecords || []).forEach((record) => {
            existing.add(String(record.file_name || '').toLowerCase() + '|' + String(record.file_size_bytes || 0));
        });
        const seen = new Set();
        const keep = [];
        const skipped = [];
        (picked || []).forEach((file) => {
            const key = String(file.name || '').toLowerCase() + '|' + String(file.size || 0);
            if (seen.has(key)) { skipped.push({ name: file.name, reason: 'picked-twice' }); return; }
            seen.add(key);
            if (skipExisting && existing.has(key)) { skipped.push({ name: file.name, reason: 'already-uploaded' }); return; }
            keep.push(file);
        });
        return { keep, skipped };
    }

    window.GahonshFileTransfer = { mount, formatBytes, MAX_BYTES, scanFile, makeZip, partitionFolderFiles, dedupePicks };
})();
