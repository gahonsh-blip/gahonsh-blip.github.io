const MAX_FILE_BYTES = 150 * 1024 * 1024;
const MAX_PART_BYTES = 10 * 1024 * 1024;
const PART_BYTES = 8 * 1024 * 1024;
const MAX_PARTS = Math.ceil(MAX_FILE_BYTES / PART_BYTES);
const MAX_ENTRIES = 50000;
const MAX_CENTRAL_BYTES = 8 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 250 * 1024 * 1024;
const BLOCKED = new Set(); // ClamAV decides malware verdicts, not extensions.
const ALLOWED = new Set(["pdf","png","jpg","jpeg","gif","webp","zip","docx","xlsx","pptx","odt","ods","odp","doc","xls","ppt","txt","md","csv","tsv","json","xml","log","yml","yaml","gitignore","html","htm","css","js","mjs","cjs","ts","tsx","jsx","vue","svelte","sql","py","php","rb","go","rs","java","c","h","cpp","cs","toml","ini","conf","properties","lock","ps1","psm1","sh","bash","zsh","bat","cmd","vbs","vbe","jse","wsf","wsh"]);
const ZIP_FAMILY = new Set(["zip","docx","xlsx","pptx","odt","ods","odp"]);
const SUPABASE_PUBLIC_API_KEY_FALLBACK = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV2ZHBtb21iZ3ltdGh6cWVncXdyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkyODA0MzEsImV4cCI6MjEwNDg1NjQzMX0.L1J-kUXqZoIua2YKq4IbpK5K_sm7tZ67U6pE3UmhvPY";
const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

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
  headers.set("apikey", env.SUPABASE_LEGACY_ANON_KEY || env.SUPABASE_ANON_KEY || SUPABASE_PUBLIC_API_KEY_FALLBACK);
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
async function adminFetch(env,path,init={}) {
 const key=env.SUPABASE_SERVICE_ROLE_KEY;if(!key)throw new Error("Private Supabase service credential is not configured.");
 const headers=new Headers(init.headers||{});headers.set("apikey",key);headers.set("Authorization","Bearer "+key);
 if(init.body&&!headers.has("Content-Type"))headers.set("Content-Type","application/json");
 const res=await fetch(env.SUPABASE_URL+path,{...init,headers}),raw=await res.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch{data=raw;}
 if(!res.ok)throw new Error((data&&(data.message||data.details||data.error))||("Private database request failed ("+res.status+")."));return data;
}
async function updateScan(env,id,patch){
 const rows=await adminFetch(env,"/rest/v1/file_transfers?id=eq."+encodeURIComponent(id)+"&storage_provider=eq.r2",{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify(patch)});
 if(!Array.isArray(rows)||!rows.length)throw new Error("File scan status update failed.");return rows[0];
}
async function processScanMessage(message,env){
 const rows=await adminFetch(env,"/rest/v1/file_transfers?id=eq."+encodeURIComponent(message.fileTransferId)+"&storage_provider=eq.r2&select=id,job_id,storage_path,file_name,file_type,file_size_bytes,scan_status"),record=Array.isArray(rows)?rows[0]:null;
 if(!record||["clean","infected","suspicious"].includes(record.scan_status))return;
 if(record.storage_path!==message.key||record.storage_path.split("/")[0]!==String(record.job_id)){await updateScan(env,record.id,{scan_status:"suspicious",scan_engine:"gahonsh-transfer-guard-v2",scan_detail:"Queued object path does not match file metadata.",scanned_at:new Date().toISOString()});return;}
 const object=await env.FILES_BUCKET.get(record.storage_path);if(!object)throw new Error("Quarantined R2 object is missing.");
 if(Number(object.size)!==Number(record.file_size_bytes)){await updateScan(env,record.id,{scan_status:"suspicious",scan_engine:"gahonsh-transfer-guard-v2",scan_detail:"Stored object size does not match metadata.",scanned_at:new Date().toISOString()});return;}
 await updateScan(env,record.id,{scan_status:"scanning",scan_engine:"ClamAV-pending",scan_detail:null,scan_started_at:new Date().toISOString(),scanned_at:null});
 const structural=await scanObject(env.FILES_BUCKET,record.storage_path,record.file_name,object.size);
 if(structural.status!=="clean"){await updateScan(env,record.id,{scan_status:"suspicious",scan_engine:"gahonsh-transfer-guard-v2",scan_detail:structural.detail,scanned_at:new Date().toISOString()});return;}
 if(!env.CLAMAV_SCANNER_URL||!env.CLAMAV_AUTH_TOKEN)throw new Error("ClamAV scanner endpoint or token is not configured.");
 const response=await fetch(String(env.CLAMAV_SCANNER_URL).replace(/\/+$/,"")+"/scan",{method:"POST",headers:{"Authorization":"Bearer "+env.CLAMAV_AUTH_TOKEN,"Content-Type":record.file_type||"application/octet-stream","X-Expected-Size":String(object.size),"X-File-Name":encodeURIComponent(record.file_name||"file")},body:object.body}),verdict=await response.json().catch(()=>null);
 if(!response.ok||!verdict||!["clean","infected"].includes(verdict.status))throw new Error((verdict&&verdict.detail)||("ClamAV HTTP "+response.status));
 await updateScan(env,record.id,{scan_status:verdict.status,scan_engine:String(verdict.engine||"ClamAV").slice(0,120),scan_detail:verdict.status==="infected"?String(verdict.signature||verdict.detail||"Malware detected.").slice(0,1000):null,scan_report_url:null,scanned_at:new Date().toISOString()});
}
async function requeuePending(env){
 const cutoff=new Date(Date.now()-10*60*1000).toISOString(),rows=await adminFetch(env,"/rest/v1/file_transfers?storage_provider=eq.r2&scan_status=eq.pending&created_at=lt."+encodeURIComponent(cutoff)+"&select=id,storage_path&order=created_at.asc&limit=50");
 for(const row of Array.isArray(rows)?rows:[]){const obj=await env.FILES_BUCKET.head(row.storage_path);if(!obj)continue;await updateScan(env,row.id,{scan_status:"queued",scan_engine:"ClamAV-queued",scan_queued_at:new Date().toISOString(),scan_detail:null});try{await env.SCAN_QUEUE.send({fileTransferId:row.id,key:row.storage_path},{delaySeconds:5});}catch(error){await updateScan(env,row.id,{scan_status:"pending",scan_engine:null,scan_detail:"Queue retry is pending; file remains private."});throw error;}}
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
 if(size<=0||size>MAX_FILE_BYTES)return {status:"suspicious",detail:"File exceeds the 150 MiB transfer limit."};
 const ext=fileExt(name),head=await readRange(bucket,key,0,Math.min(size,512)),zip=head[0]===0x50&&head[1]===0x4b&&[0x03,0x05].includes(head[2]);
 if(ZIP_FAMILY.has(ext)&&!zip)return {status:"suspicious",detail:"Archive-based document extension does not match ZIP content."};
 if(!(ZIP_FAMILY.has(ext)||zip))return {status:"clean",detail:null};
 const tail=await readRange(bucket,key,Math.max(0,size-65557),Math.min(size,65557)),info=scanZipDirectory(tail,size);
 if(typeof info==="string")return {status:"suspicious",detail:info};
 const central=info.size?await readRange(bucket,key,info.offset,info.size):new Uint8Array(),view=new DataView(central.buffer,central.byteOffset,central.byteLength),decoder=new TextDecoder();
 let cursor=0,expanded=0,fileCount=0;
 for(let i=0;i<info.count;i++){
  if(cursor+46>central.length||view.getUint32(cursor,true)!==0x02014b50)return {status:"suspicious",detail:"ZIP entry metadata is malformed."};
  const flags=view.getUint16(cursor+8,true),method=view.getUint16(cursor+10,true),compressed=view.getUint32(cursor+20,true),uncompressed=view.getUint32(cursor+24,true),nl=view.getUint16(cursor+28,true),el=view.getUint16(cursor+30,true),cl=view.getUint16(cursor+32,true),external=view.getUint32(cursor+38,true),ns=cursor+46,next=ns+nl+el+cl;
  if(next>central.length)return {status:"suspicious",detail:"ZIP entry name is truncated."};
  const entry=decoder.decode(central.subarray(ns,ns+nl)),mode=external>>>16,isDirectory=entry.endsWith('/')||(mode&0xf000)===0x4000;
  if(flags&1)return {status:"suspicious",detail:"Encrypted ZIP entries cannot be inspected safely."};
  if(![0,8].includes(method))return {status:"suspicious",detail:"ZIP uses an unsupported compression method."};
  if(compressed===0xffffffff||uncompressed===0xffffffff)return {status:"suspicious",detail:"ZIP64 entries are not supported by the archive safety guard."};
  if(!isDirectory&&uncompressed>100*1024*1024)return {status:"suspicious",detail:"An archive entry exceeds the 100 MiB safety limit."};
  if(!isDirectory&&compressed===0&&uncompressed>0)return {status:"suspicious",detail:"ZIP entry has an invalid zero compressed size."};
  if(!isDirectory&&compressed>0&&uncompressed/compressed>100)return {status:"suspicious",detail:"Archive compression ratio exceeds the ZIP-bomb safety limit."};
  if(!isDirectory){fileCount++;if(fileCount>20000)return {status:"suspicious",detail:"Archive contains more than 20,000 files."};expanded+=uncompressed;if(expanded>MAX_EXPANDED_BYTES)return {status:"suspicious",detail:"Archive expands beyond the 250 MiB safety limit."};}
  if((mode&0xf000)===0xa000)return {status:"suspicious",detail:"Symbolic links are not accepted inside project archives."};
  if(/^(?:[a-zA-Z]:|\\\\)/.test(entry)||entry.split(/[\\\\/]/).some(p=>p===".."))return {status:"suspicious",detail:"Archive contains an unsafe path (path traversal)."};
  cursor=next;
 }
 return {status:"clean",detail:null};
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
  const token=bearer(request);
  let user;
  try { user=await userFor(env,token); }
  catch(e) { return response(401,{error:e.message},origin); }
  try {
    if(request.method==="POST" && path==="/v1/uploads/start") {
      const body=await request.json();
      const jobId=String(body.jobId || ""), name=safeName(body.fileName), size=Number(body.fileSize), contentType=String(body.contentType || "application/octet-stream");
      if(!/^[0-9a-f-]{36}$/i.test(jobId)) return response(400,{error:"Invalid project reference."},origin);
      if(!Number.isSafeInteger(size) || size<1 || size>MAX_FILE_BYTES) return response(413,{error:"Maximum file size is 150 MiB."},origin);
      if(BLOCKED.has(fileExt(name))) return response(415,{error:"Executable or script-launcher file types are not accepted."},origin);
      // Any file type is accepted: a client needs design files, archives, fonts, data dumps and builds, not a fixed list. Content is never executed here; unknown types are served as application/octet-stream.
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
      if(record.scan_status!=="pending") return response(200,{ok:true,complete:true,status:record.scan_status,fileTransferId:id},origin);
      if(record.scan_status!=="pending") return response(409,{error:"This upload is no longer pending."},origin);
      const completedObject=await env.FILES_BUCKET.head(record.storage_path);
      if(completedObject) return response(200,{ok:true,complete:true,status:"pending",fileTransferId:id},origin);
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
      const structural=await scanObject(env.FILES_BUCKET,record.storage_path,record.file_name,completed.size);
      if(structural.status!=="clean"){await updateScan(env,id,{scan_status:"suspicious",scan_engine:"gahonsh-transfer-guard-v2",scan_detail:structural.detail,scanned_at:new Date().toISOString()});return response(422,{status:"suspicious",detail:structural.detail,fileTransferId:id},origin);}
      await updateScan(env,id,{scan_status:"queued",scan_engine:"ClamAV-queued",scan_detail:null,scan_queued_at:new Date().toISOString(),scan_started_at:null,scanned_at:null});
      try{await env.SCAN_QUEUE.send({fileTransferId:id,key:record.storage_path},{delaySeconds:5});}
      catch(error){await updateScan(env,id,{scan_status:"pending",scan_engine:null,scan_detail:"Upload stored privately; scheduled recovery will enqueue its antivirus scan."});throw error;}
      return response(202,{status:"queued",engine:"ClamAV",detail:"Upload complete. Antivirus scanning is running; the file remains private until a clean verdict.",fileTransferId:id},origin);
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
      if(record.scan_status!=="clean" || !String(record.scan_engine||"").startsWith("ClamAV")) return response(423,{error:"This file is quarantined until ClamAV confirms it is clean."},origin);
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
 async fetch(request,env){return handle(request,env);},
 async queue(batch,env){for(const msg of batch.messages){try{await processScanMessage(msg.body,env);msg.ack();}catch(error){console.error("[clamav-queue]",error instanceof Error?error.message:"scan failed");if(Number(msg.attempts||1)>=5){try{await updateScan(env,msg.body.fileTransferId,{scan_status:"error",scan_engine:"ClamAV-unavailable",scan_detail:"Antivirus scan did not complete after retries. File remains quarantined; administrator retry required."});msg.ack();}catch{msg.retry({delaySeconds:300});}}else msg.retry({delaySeconds:Math.min(300,15*Math.max(1,msg.attempts||1))});}}},
 async scheduled(controller,env,ctx){ctx.waitUntil(requeuePending(env).catch(error=>console.error("[clamav-recovery]",error instanceof Error?error.message:"recovery failed")));}
};
