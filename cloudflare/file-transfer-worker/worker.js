import { processR2ScanMessage } from "./queue-scanner.mjs";
const MAX_FILE_BYTES = 150 * 1024 * 1024;
const EXTENSIONLESS_TEXT_FILES = new Set(["README","LICENSE","NOTICE","AUTHORS","COPYING","CONTRIBUTING","CODE_OF_CONDUCT","DOCKERFILE","MAKEFILE"]);
const MAX_PART_BYTES = 10 * 1024 * 1024;
const PART_BYTES = 8 * 1024 * 1024;
const MAX_PARTS = Math.ceil(MAX_FILE_BYTES / PART_BYTES);
const MAX_ENTRIES = 50000;
const MAX_CENTRAL_BYTES = 8 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 250 * 1024 * 1024;
const BLOCKED = new Set(["exe","msi","com","scr","pif","cpl","dll","sys","vbs","vbe","jse","wsf","wsh","hta","lnk","reg","msc","bat","cmd","sh","bash","zsh","jar","class","apk","dmg","deb","rpm","iso","img"]);
const ALLOWED = new Set(["pdf","png","jpg","jpeg","gif","webp","zip","docx","xlsx","pptx","odt","ods","odp","doc","xls","ppt","txt","md","csv","tsv","json","xml","log","yml","yaml","gitignore","html","htm","css","js","mjs","cjs","ts","tsx","jsx","vue","svelte","sql","py","php","rb","go","rs","java","c","h","cpp","cs","toml","ini","conf","properties","lock","ps1","psm1","mp3","wav","ogg","m4a","flac","mp4","mov","avi","webm","mkv","psd","ai","eps","tif","tiff","heic","parquet","feather","avro","ndjson","sqlite"]);
const BINARY_SIGNATURES = {
  mp3: b => (b[0]===0x49 && b[1]===0x44 && b[2]===0x33) || (b[0]===0xff && (b[1]&0xe0)===0xe0),
  wav: b => b.length>=12 && String.fromCharCode(...b.subarray(0,4))==="RIFF" && String.fromCharCode(...b.subarray(8,12))==="WAVE",
  ogg: b => String.fromCharCode(...b.subarray(0,4))==="OggS",
  flac: b => String.fromCharCode(...b.subarray(0,4))==="fLaC",
  m4a: b => b.length>=12 && String.fromCharCode(...b.subarray(4,8))==="ftyp",
  mp4: b => b.length>=12 && String.fromCharCode(...b.subarray(4,8))==="ftyp",
  mov: b => b.length>=12 && String.fromCharCode(...b.subarray(4,8))==="ftyp",
  avi: b => b.length>=12 && String.fromCharCode(...b.subarray(0,4))==="RIFF" && String.fromCharCode(...b.subarray(8,11))==="AVI",
  webm: b => b[0]===0x1a && b[1]===0x45 && b[2]===0xdf && b[3]===0xa3,
  mkv: b => b[0]===0x1a && b[1]===0x45 && b[2]===0xdf && b[3]===0xa3,
  psd: b => String.fromCharCode(...b.subarray(0,4))==="8BPS",
  ai: b => String.fromCharCode(...b.subarray(0,5))==="%PDF-" || String.fromCharCode(...b.subarray(0,10))==="%!PS-Adobe",
  eps: b => String.fromCharCode(...b.subarray(0,10))==="%!PS-Adobe",
  tif: b => (b[0]===0x49 && b[1]===0x49 && b[2]===0x2a && b[3]===0) || (b[0]===0x4d && b[1]===0x4d && b[2]===0 && b[3]===0x2a),
  tiff: b => (b[0]===0x49 && b[1]===0x49 && b[2]===0x2a && b[3]===0) || (b[0]===0x4d && b[1]===0x4d && b[2]===0 && b[3]===0x2a),
  heic: b => b.length>=12 && String.fromCharCode(...b.subarray(4,8))==="ftyp" && /^(heic|heix|hevc|mif1|msf1)$/.test(String.fromCharCode(...b.subarray(8,12))),
  parquet: b => String.fromCharCode(...b.subarray(0,4))==="PAR1",
  feather: b => String.fromCharCode(...b.subarray(0,6))==="ARROW1",
  avro: b => b[0]===0x4f && b[1]===0x62 && b[2]===0x6a && b[3]===0x01,
  sqlite: b => String.fromCharCode(...b.subarray(0,15))==="SQLite format 3"
};
const ZIP_FAMILY = new Set(["zip","docx","xlsx","pptx","odt","ods","odp"]);

function response(status, body, origin) {
  return new Response(JSON.stringify(body), { status, headers: cors(origin) });
}
function cors(origin) {
  const allowed = new Set(["https://gahonsh-blip.github.io","https://gahonsh.com","https://www.gahonsh.com","http://localhost:3000","http://localhost:5173","http://localhost:5500","http://127.0.0.1:3000","http://127.0.0.1:5173","http://127.0.0.1:5500"]);
  const headers = new Headers({
    "Content-Type":"application/json",
    "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods":"GET, POST, PUT, OPTIONS",
    "Access-Control-Max-Age":"86400",
    "Vary":"Origin"
  });
  if (origin && allowed.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}
function fileExt(name) {
  const leaf = String(name || "").split(/[\\/]/).pop() || "";
  const i = leaf.lastIndexOf(".");
  return i < 0 ? "" : leaf.slice(i + 1).toLowerCase();
}
function safeName(name) {
  return String(name || "file").split(/[\\/]/).pop().replace(/[^a-zA-Z0-9._-]/g,"_").replace(/\.{2,}/g,".").slice(0,120) || "file";
}
function bearer(req) {
  const value = req.headers.get("Authorization") || "";
  return /^Bearer\s+\S+$/i.test(value) ? value.replace(/^Bearer\s+/i,"") : "";
}
async function sbFetch(env, path, token, init={}) {
  const headers = new Headers(init.headers || {});
  const apiKey = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
  if (!apiKey) throw new Error("Supabase public API key is not configured on the file-transfer Worker.");
  headers.set("apikey", apiKey);
  headers.set("Authorization", "Bearer " + token);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type","application/json");
  const res = await fetch(env.SUPABASE_URL + path, {...init, headers});
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error((data && (data.message || data.error_description || data.details)) || ("Supabase request failed (" + res.status + ")."));
  return data;
}
async function userFor(env, token) {
  if (!token) throw new Error("Sign in to use project file transfer.");
  const user = await sbFetch(env, "/auth/v1/user", token);
  if (!user || !user.id) throw new Error("Your session is invalid. Sign in again.");
  return user;
}
async function recordFor(env, token, id) {
  const rows = await sbFetch(env, "/rest/v1/file_transfers?id=eq."+encodeURIComponent(id)+"&select=*", token);
  return Array.isArray(rows) ? rows[0] : null;
}
async function removeRecord(env, token, id) {
  await sbFetch(env, "/rest/v1/file_transfers?id=eq."+encodeURIComponent(id), token, {method:"DELETE"});
}
async function finalizeScan(env, token, id, status, detail) {
  const engine = "gahonsh-r2-structure-v1";
  const scannedAt = new Date().toISOString();
  const message = [id,status,engine,detail || "",scannedAt].join("\n");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.FILE_SCAN_HMAC_SECRET), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const signature = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message)))).map(x=>x.toString(16).padStart(2,"0")).join("");
  await sbFetch(env, "/rest/v1/rpc/finalize_r2_file_scan", token, {
    method:"POST",
    body:JSON.stringify({p_file_transfer_id:id,p_status:status,p_engine:engine,p_detail:detail,p_scanned_at:scannedAt,p_signature:signature})
  });
  return {status,engine,detail};
}
async function readRange(bucket,key,offset,length) {
  const obj = await bucket.get(key,{range:{offset,length}});
  if (!obj) throw new Error("Uploaded object is missing.");
  return new Uint8Array(await obj.arrayBuffer());
}
function scanZipDirectory(bytes, fileSize) {
  if (bytes.length < 22) return "ZIP archive is truncated.";
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let eocd=-1;
  const start=Math.max(0,bytes.length-65557);
  for(let i=bytes.length-22;i>=start;i--) {
    if(view.getUint32(i,true)===0x06054b50){eocd=i;break;}
  }
  if(eocd<0 || eocd+22>bytes.length) return "ZIP central directory is missing or malformed.";
  const disk=view.getUint16(eocd+4,true), centralDisk=view.getUint16(eocd+6,true);
  const diskCount=view.getUint16(eocd+8,true), count=view.getUint16(eocd+10,true);
  const size=view.getUint32(eocd+12,true), offset=view.getUint32(eocd+16,true);
  if(disk || centralDisk || diskCount!==count) return "Multi-disk ZIP archives are not accepted.";
  if(count===0xffff || size===0xffffffff || offset===0xffffffff) return "ZIP64 archives are not supported by the free safety scanner.";
  const absoluteEocd=fileSize-bytes.length+eocd;
  if(count>MAX_ENTRIES || size>MAX_CENTRAL_BYTES || offset+size>absoluteEocd) return "Archive has too many entries or an invalid/oversized central directory.";
  return {count,size,offset,eocd};
}
async function scanObject(bucket,key,name,size) {
  if(size<=0 || size>MAX_FILE_BYTES) return {status:"suspicious",detail:"File exceeds the 150 MiB safety limit."};
  const ext=fileExt(name);
  if(BLOCKED.has(ext)) return {status:"suspicious",detail:"Executable or script-launcher file types are not accepted."};
  const head=await readRange(bucket,key,0,Math.min(size,2*1024*1024));
  const signatureCheck=BINARY_SIGNATURES[ext];
  if(signatureCheck && !signatureCheck(head)) return {status:"suspicious",detail:"Binary file signature does not match its extension."};
  const text=new TextDecoder().decode(head);
  if((head[0]===0x4d && head[1]===0x5a) || (head[0]===0x7f && head[1]===0x45 && head[2]===0x4c && head[3]===0x46) ||
     (head[0]===0xcf && head[1]===0xfa && head[2]===0xed && head[3]===0xfe) ||
     (head[0]===0xca && head[1]===0xfe && head[2]===0xba && head[3]===0xbe)) {
    return {status:"suspicious",detail:"Executable file signature detected."};
  }
  const zipSignature=head[0]===0x50 && head[1]===0x4b && [0x03,0x05].includes(head[2]);
  if(ZIP_FAMILY.has(ext) && !zipSignature) return {status:"suspicious",detail:"Office/archive extension does not match ZIP content."};
  if(ext==="pdf" && !(head[0]===0x25 && head[1]===0x50 && head[2]===0x44 && head[3]===0x46)) return {status:"suspicious",detail:"PDF extension does not match file signature."};
  if(ext==="png" && !(head[0]===0x89 && head[1]===0x50 && head[2]===0x4e && head[3]===0x47)) return {status:"suspicious",detail:"PNG extension does not match file signature."};
  if(["jpg","jpeg"].includes(ext) && !(head[0]===0xff && head[1]===0xd8 && head[2]===0xff)) return {status:"suspicious",detail:"JPEG extension does not match file signature."};
  if(ext==="gif" && !(text.startsWith("GIF87a") || text.startsWith("GIF89a"))) return {status:"suspicious",detail:"GIF extension does not match file signature."};
  if(ext==="webp" && !(text.slice(0,4)==="RIFF" && text.slice(8,12)==="WEBP")) return {status:"suspicious",detail:"WebP extension does not match file signature."};
  if(["doc","xls","ppt"].includes(ext) && !(head[0]===0xd0 && head[1]===0xcf && head[2]===0x11 && head[3]===0xe0 && head[4]===0xa1 && head[5]===0xb1 && head[6]===0x1a && head[7]===0xe1)) return {status:"suspicious",detail:"Legacy Office document extension does not match OLE content."};
  if(["txt","md","csv","tsv","json","xml","log","yml","yaml","gitignore","html","htm","css","js","mjs","cjs","ts","tsx","jsx","vue","svelte","sql","py","php","rb","go","rs","java","c","h","cpp","cs","toml","ini","conf","properties","lock","ps1","psm1"].includes(ext) && head.subarray(0,512).includes(0)) return {status:"suspicious",detail:"Text file contains binary data."};
  const isZip=ZIP_FAMILY.has(ext) || zipSignature;
  if(!isZip) {
    if(ext==="pdf") {
      const tailBytes=await readRange(bucket,key,Math.max(0,size-2*1024*1024),Math.min(size,2*1024*1024));
      const sample=text+new TextDecoder().decode(tailBytes);
      if(["/JavaScript","/JS","/Launch","/EmbeddedFile","/OpenAction"].some(marker=>sample.includes(marker))) return {status:"suspicious",detail:"PDF contains active content markers."};
    }
    return {status:"pending",detail:"Structural checks passed; awaiting an authenticated ClamAV verdict. Download remains blocked."};
  }
  if(!zipSignature) return {status:"suspicious",detail:"ZIP extension does not match archive signature."};
  const tail=await readRange(bucket,key,Math.max(0,size-65557),Math.min(size,65557));
  const info=scanZipDirectory(tail,size);
  if(typeof info==="string") return {status:"suspicious",detail:info};
  const central=info.size ? await readRange(bucket,key,info.offset,info.size) : new Uint8Array();
  const view=new DataView(central.buffer,central.byteOffset,central.byteLength);
  const decoder=new TextDecoder();
  let cursor=0,expanded=0,fileCount=0;
  for(let i=0;i<info.count;i++) {
    if(cursor+46>central.length || view.getUint32(cursor,true)!==0x02014b50) return {status:"suspicious",detail:"ZIP entry metadata is malformed."};
    const flags=view.getUint16(cursor+8,true), method=view.getUint16(cursor+10,true);
    const compressed=view.getUint32(cursor+20,true), uncompressed=view.getUint32(cursor+24,true);
    const nameLength=view.getUint16(cursor+28,true), extraLength=view.getUint16(cursor+30,true), commentLength=view.getUint16(cursor+32,true);
    const external=view.getUint32(cursor+38,true), nameStart=cursor+46, next=nameStart+nameLength+extraLength+commentLength;
    if(next>central.length) return {status:"suspicious",detail:"ZIP entry name is truncated."};
    const entry=decoder.decode(central.subarray(nameStart,nameStart+nameLength));
    const mode=external>>>16, isDirectory=entry.endsWith("/") || (mode&0xf000)===0x4000;
    if(flags&1) return {status:"suspicious",detail:"Encrypted ZIP entries are not accepted."};
    if(![0,8].includes(method)) return {status:"suspicious",detail:"ZIP uses an unsupported compression method."};
    if(compressed===0xffffffff || uncompressed===0xffffffff) return {status:"suspicious",detail:"ZIP64 entries are not supported."};
    if(!isDirectory && uncompressed>100*1024*1024) return {status:"suspicious",detail:"An archive entry exceeds the 100 MiB limit."};
    if(!isDirectory && compressed===0 && uncompressed>0) return {status:"suspicious",detail:"ZIP entry has an invalid zero compressed size."};
    if(!isDirectory && compressed>0 && uncompressed/compressed>100) return {status:"suspicious",detail:"Archive compression ratio is too high (possible ZIP bomb)."};
    if(!isDirectory) {
      fileCount++;
      if(fileCount>20000) return {status:"suspicious",detail:"Archive contains more than 20,000 files."};
      expanded+=uncompressed;
      if(expanded>MAX_EXPANDED_BYTES) return {status:"suspicious",detail:"Archive expands beyond the 250 MiB safety limit."};
    }
    if((mode&0xf000)===0xa000) return {status:"suspicious",detail:"Symbolic links are not accepted inside project archives."};
    if(/^(?:[a-zA-Z]:|\\\\)/.test(entry) || entry.split(/[\\/]/).some(p=>p==="..")) return {status:"suspicious",detail:"Archive contains an unsafe path (path traversal)."};
    const leaf=entry.split(/[\\/]/).pop() || entry, entryExt=fileExt(leaf);
    if(BLOCKED.has(entryExt) || /^vbaProject\.bin$/i.test(leaf)) return {status:"suspicious",detail:"Archive contains a prohibited executable, script launcher or VBA macro: "+leaf};
    if(ext==="zip" && ["zip","rar","7z","gz","tar"].includes(entryExt)) return {status:"suspicious",detail:"Nested archive detected: "+entry+". Extract and review this archive, then upload it separately. The outer archive was not approved."};
    cursor=next;
  }
  return {status:"pending",detail:"Structural checks passed; awaiting an authenticated ClamAV verdict. Download remains blocked."};
}
async function authorizedRecord(env,token,id,userId) {
  const record=await recordFor(env,token,id);
  if(!record) throw new Error("File record not found or you do not have project access.");
  if(record.storage_provider!=="r2") throw new Error("This file is not stored in the R2 transfer service.");
  if(userId && record.uploaded_by!==userId) throw new Error("Only the uploader can continue this upload.");
  return record;
}
async function handle(request,env) {
  const origin=request.headers.get("Origin") || "";
  if(request.method==="OPTIONS") return new Response(null,{status:204,headers:cors(origin)});
  const url=new URL(request.url), path=url.pathname.replace(/\/+$/,"") || "/";
  if(request.method==="GET" && path==="/health") return response(200,{ok:true,service:"gahonsh-r2-file-transfer",maxFileBytes:MAX_FILE_BYTES,partBytes:PART_BYTES},origin);
  if(request.method==="GET" && path==="/health/supabase") {
    const apiKey=env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
    if(!apiKey || !env.SUPABASE_URL) return response(503,{ok:false,service:"supabase-auth"},origin);
    const check=await fetch(env.SUPABASE_URL+"/auth/v1/health",{headers:{"apikey":apiKey}});
    return check.ok ? response(200,{ok:true,service:"supabase-auth"},origin) : response(503,{ok:false,service:"supabase-auth",status:check.status},origin);
  }
  const token=bearer(request);
  let user;
  try { user=await userFor(env,token); }
  catch(e) { return response(401,{error:e.message},origin); }
  try {
    if(request.method==="POST" && path==="/v1/uploads/start") {
      const body=await request.json();
      const jobId=String(body.jobId || ""), name=safeName(body.fileName), size=Number(body.fileSize);
      let contentType=String(body.contentType || "application/octet-stream");
      if(!/^[0-9a-f-]{36}$/i.test(jobId)) return response(400,{error:"Invalid project reference."},origin);
      if(!Number.isSafeInteger(size) || size<1 || size>MAX_FILE_BYTES) return response(413,{error:"Maximum file size is 150 MiB."},origin);
      if(BLOCKED.has(fileExt(name))) return response(415,{error:"Executable or script-launcher file types are not accepted."},origin);
      if(!ALLOWED.has(fileExt(name)) && !EXTENSIONLESS_TEXT_FILES.has(name.toUpperCase())) contentType="application/octet-stream";
      const key=jobId+"/"+crypto.randomUUID()+"-"+name;
      const inserted=await sbFetch(env,"/rest/v1/file_transfers?select=*",token,{
        method:"POST",headers:{"Prefer":"return=representation"},
        body:JSON.stringify({job_id:jobId,proposal_id:body.proposalId || null,uploaded_by:user.id,file_name:name,storage_path:key,file_type:contentType,file_size_bytes:size,scope:body.scope==="proposal"?"proposal":"job",storage_provider:"r2",scan_status:"pending",scan_engine:null})
      });
      const record=Array.isArray(inserted)?inserted[0]:null;
      if(!record?.id) throw new Error("Could not create the secure file record.");
      try {
        const upload=await env.FILES_BUCKET.createMultipartUpload(key,{httpMetadata:{contentType}});
        return response(200,{fileTransferId:record.id,uploadId:upload.uploadId,key,partBytes:PART_BYTES,maxFileBytes:MAX_FILE_BYTES},origin);
      } catch(e) {
        await removeRecord(env,token,record.id).catch(()=>{});
        throw e;
      }
    }
    if(request.method==="POST" && path==="/v1/uploads/resume") {
      const body=await request.json(), id=String(body.fileTransferId || ""), uploadId=String(body.uploadId || "");
      if(!/^[0-9a-f-]{36}$/i.test(id) || !uploadId) return response(400,{error:"Invalid resume request."},origin);
      const record=await authorizedRecord(env,token,id,user.id);
      if(Number(record.file_size_bytes)!==Number(body.fileSize) || record.file_name!==safeName(body.fileName)) {
        return response(409,{error:"This upload cannot be resumed with the selected file."},origin);
      }
      if(record.scan_status==="clean") return response(200,{ok:true,complete:true,fileTransferId:id},origin);
      if(record.scan_status!=="pending") return response(409,{error:"This upload is no longer pending."},origin);
      env.FILES_BUCKET.resumeMultipartUpload(record.storage_path,uploadId);
      return response(200,{ok:true,complete:false,fileTransferId:id,uploadId,partBytes:PART_BYTES,maxFileBytes:MAX_FILE_BYTES},origin);
    }
    if(request.method==="PUT" && path==="/v1/uploads/part") {
      const id=url.searchParams.get("id") || "", uploadId=url.searchParams.get("uploadId") || "", partNumber=Number(url.searchParams.get("partNumber"));
      if(!/^[0-9a-f-]{36}$/i.test(id) || !uploadId || !Number.isInteger(partNumber) || partNumber<1 || partNumber>MAX_PARTS) return response(400,{error:"Invalid multipart upload details."},origin);
      const record=await authorizedRecord(env,token,id,user.id);
      if(record.scan_status!=="pending" || partNumber>Math.ceil(Number(record.file_size_bytes)/PART_BYTES)) return response(409,{error:"This upload is no longer active."},origin);
      const length=Number(request.headers.get("Content-Length") || 0);
      if(length>MAX_PART_BYTES) return response(413,{error:"Upload part exceeds 10 MiB."},origin);
      const upload=env.FILES_BUCKET.resumeMultipartUpload(record.storage_path,uploadId);
      const part=await upload.uploadPart(partNumber,request.body);
      return response(200,{partNumber,etag:part.etag},origin);
    }
    if(request.method==="POST" && path==="/v1/uploads/complete") {
      const body=await request.json(), id=String(body.fileTransferId || ""), uploadId=String(body.uploadId || "");
      if(!/^[0-9a-f-]{36}$/i.test(id) || !uploadId || !Array.isArray(body.parts) || !body.parts.length || body.parts.length>MAX_PARTS) return response(400,{error:"Invalid upload completion request."},origin);
      const record=await authorizedRecord(env,token,id,user.id);
      if(record.scan_status!=="pending") return response(409,{error:"This upload is no longer pending."},origin);
      const expectedParts=Math.ceil(Number(record.file_size_bytes)/PART_BYTES);
      const parts=body.parts.map(p=>({partNumber:Number(p.partNumber),etag:String(p.etag || "")})).sort((a,b)=>a.partNumber-b.partNumber);
      if(parts.length!==expectedParts || parts.some((p,i)=>!Number.isInteger(p.partNumber) || p.partNumber!==i+1 || !p.etag)) return response(400,{error:"Multipart part list is invalid."},origin);
      const upload=env.FILES_BUCKET.resumeMultipartUpload(record.storage_path,uploadId);
      const completed=await upload.complete(parts);
      if(completed.size!==Number(record.file_size_bytes)) {
        await env.FILES_BUCKET.delete(record.storage_path);
        const verdict=await finalizeScan(env,token,id,"suspicious","Uploaded object size does not match the declared file size.");
        return response(422,{...verdict,error:verdict.detail},origin);
      }
      const verdict=await scanObject(env.FILES_BUCKET,record.storage_path,record.file_name,completed.size);
      if(verdict.status==="pending") {
        if(!env.SCAN_QUEUE) return response(503,{status:"pending",error:"Antivirus queue is not configured. File remains quarantined.",fileTransferId:id},origin);
        await env.SCAN_QUEUE.send({version:1,fileTransferId:id,storagePath:record.storage_path,fileName:record.file_name,fileSize:completed.size,uploadedBy:user.id});
        return response(202,{status:"pending",engine:"gahonsh-r2-structure-v1",detail:"Structural checks passed. File is queued for ClamAV; downloads remain blocked.",fileTransferId:id},origin);
      }
      const saved=await finalizeScan(env,token,id,verdict.status,verdict.detail);
      return response(422,{...saved,fileTransferId:id},origin);
    }
    if(request.method==="POST" && path==="/v1/uploads/retry-scan") {
      const body=await request.json(), id=String(body.fileTransferId || "");
      if(!/^[0-9a-f-]{36}$/i.test(id)) return response(400,{error:"Invalid file reference."},origin);
      const record=await authorizedRecord(env,token,id,user.id);
      if(record.scan_status!=="pending" || record.storage_provider!=="r2") return response(409,{error:"Only quarantined R2 files can be re-queued."},origin);
      if(!env.SCAN_QUEUE) return response(503,{status:"pending",error:"Antivirus queue is not configured."},origin);
      const object=await env.FILES_BUCKET.head(record.storage_path);
      if(!object || object.size!==Number(record.file_size_bytes)) return response(404,{status:"pending",error:"Quarantined object is missing or its size does not match."},origin);
      await env.SCAN_QUEUE.send({version:1,fileTransferId:id,storagePath:record.storage_path,fileName:record.file_name,fileSize:object.size,uploadedBy:user.id});
      return response(202,{status:"pending",fileTransferId:id,detail:"File was re-queued for ClamAV. Downloads remain blocked."},origin);
    }
    if(request.method==="POST" && path==="/v1/uploads/cancel") {
      const body=await request.json(), id=String(body.fileTransferId || ""), uploadId=String(body.uploadId || "");
      const record=await authorizedRecord(env,token,id,user.id);
      if(uploadId) {
        try { await env.FILES_BUCKET.resumeMultipartUpload(record.storage_path,uploadId).abort(); } catch(e) {}
      }
      await env.FILES_BUCKET.delete(record.storage_path);
      await removeRecord(env,token,id);
      return response(200,{ok:true},origin);
    }
    const downloadMatch=path.match(/^\/v1\/files\/([0-9a-f-]{36})$/i);
    if(request.method==="GET" && downloadMatch) {
      const record=await recordFor(env,token,downloadMatch[1]);
      if(!record || record.storage_provider!=="r2") return response(404,{error:"File not found."},origin);
      if(record.scan_status!=="clean") return response(423,{error:"This file is quarantined until the server safety scan passes."},origin);
      const object=await env.FILES_BUCKET.get(record.storage_path);
      if(!object) return response(404,{error:"Stored file is missing."},origin);
      const headers=cors(origin);
      headers.set("Content-Type",record.file_type || "application/octet-stream");
      headers.set("Content-Length",String(object.size));
      headers.set("Content-Disposition","attachment; filename*=UTF-8''"+encodeURIComponent(record.file_name || "download"));
      headers.set("Cache-Control","private, no-store");
      headers.set("X-Content-Type-Options","nosniff");
      return new Response(object.body,{status:200,headers});
    }
    const deleteMatch=path.match(/^\/v1\/files\/([0-9a-f-]{36})\/delete$/i);
    if(request.method==="POST" && deleteMatch) {
      const id=deleteMatch[1], record=await recordFor(env,token,id);
      if(!record || record.storage_provider!=="r2") return response(404,{error:"File not found."},origin);
      let canDelete=record.uploaded_by===user.id;
      if(!canDelete) {
        const profiles=await sbFetch(env,"/rest/v1/profiles?id=eq."+encodeURIComponent(user.id)+"&select=role",token);
        canDelete=Array.isArray(profiles) && profiles[0]?.role==="admin";
      }
      if(!canDelete) return response(403,{error:"You cannot remove this file."},origin);
      await removeRecord(env,token,id);
      await env.FILES_BUCKET.delete(record.storage_path);
      return response(200,{ok:true},origin);
    }
    return response(404,{error:"Route not found."},origin);
  } catch(e) {
    return response(400,{error:e instanceof Error?e.message:"File transfer failed."},origin);
  }
}
export default {
  async fetch(request, env) {
    return handle(request, env);
  },
  async queue(batch, env) {
    for (const message of batch.messages) {
      try {
        await processR2ScanMessage(message.body, env);
        message.ack();
      } catch (error) {
        console.error("[r2-scan-queue] processing failed; message will retry:", error);
        message.retry({ delaySeconds: 60 });
      }
    }
  }
};
