import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = readFileSync("assets/js/file-transfer.js", "utf8");
const window = {};
const context = { window, TextDecoder, TextEncoder, Uint8Array, DataView, Blob, console, setTimeout, clearTimeout };
vm.runInNewContext(source, context, { filename: "assets/js/file-transfer.js" });
assert.equal(typeof window.GahonshFileTransfer?.scanFile, "function", "scanner API is exposed");
assert.equal(typeof window.GahonshFileTransfer?.makeZip, "function", "folder ZIP builder is exposed");
assert.equal(typeof window.GahonshFileTransfer?.partitionFolderFiles, "function", "folder archive partitioner is exposed");
assert.doesNotMatch(source, /EICAR_SIGNATURE/, "browser structural scanner must not contain an unused antivirus marker");
assert.match(source, /\.gft-folder-input\s*\{[^}]*clip:\s*rect\(0,0,0,0\)/, "folder picker must be visually hidden without display:none so its associated label opens the native picker");
assert.match(source, /\.gft-folder-input:focus-visible\s*\+\s*\.gft-btn/, "folder picker must expose a visible keyboard focus indicator on its label");

const folderSelection = window.GahonshFileTransfer.partitionFolderFiles([
  { name: "index.html" },
  { name: "assets/site.css" },
  { name: "gahonsh-play-school-project-files.zip" },
  { name: "GAHONSH-PRESCHOOL-COMPLETE-PROJECT.zip" },
  { name: "notes.txt" }
]);
assert.deepEqual(Array.from(folderSelection.regularFiles, file => file.name), ["index.html", "assets/site.css", "notes.txt"]);
assert.deepEqual(Array.from(folderSelection.archiveFiles, file => file.name), [
  "gahonsh-play-school-project-files.zip",
  "GAHONSH-PRESCHOOL-COMPLETE-PROJECT.zip"
], "intended ZIP deliverables are kept separate from the generated folder archive");

function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.from(entry.data || "source", "utf8");
    const flags = entry.flags || 0;
    const compressed = entry.compressed ?? data.length;
    const uncompressed = entry.uncompressed ?? data.length;
    const local = Buffer.alloc(30 + name.length + data.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(compressed, 18);
    local.writeUInt32LE(uncompressed, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    data.copy(local, 30 + name.length);
    locals.push(local);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(compressed, 20);
    central.writeUInt32LE(uncompressed, 24);
    central.writeUInt16LE(name.length, 28);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const count = centrals.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

async function scan(name, bytes) {
  const blob = new Blob([bytes]);
  return window.GahonshFileTransfer.scanFile(blob, name);
}

const generatedFolder = await window.GahonshFileTransfer.makeZip([
  { path: "gahonsh-play-school/index.php", blob: new Blob(["<?php echo home;"]) },
  { path: "gahonsh-play-school/theme/header.php", blob: new Blob(["<?php // header"]) },
  { path: "gahonsh-play-school/theme/assets/site.css", blob: new Blob(["body { color: #123; }"]) },
  { path: "gahonsh-play-school/.gitignore", blob: new Blob(["vendor/"]) }
], 25 * 1024 * 1024);
const generatedFolderScan = await scan("gahonsh-play-school-project-files.zip", generatedFolder);
assert.equal(generatedFolderScan.status, "clean", "browser-generated folder ZIP with nested PHP and .gitignore should pass scanner");

const website = await scan("website-source.zip", zip([
  { name: "contact.html", data: "<!doctype html><html><body>Contact</body></html>" },
  { name: "routine.html", data: "<!doctype html><html><body>Routine</body></html>" },
  { name: "safety.html", data: "<!doctype html><html><body>Safety</body></html>" },
  { name: "assets/site.css", data: "body { font-family: sans-serif; }" },
  { name: "assets/site.js", data: "document.addEventListener('DOMContentLoaded', () => {});" },
  { name: "functions.php", data: "<?php echo 'source';" },
  { name: "header.php", data: "<?php // header source" },
  { name: "footer.php", data: "<?php // footer source" },
  { name: ".gitignore", data: "node_modules/" }
]));
assert.equal(website.status, "clean", "normal website source ZIP should pass");

const nestedZipBytes = zip([{ name: "theme/style.css", data: "body { color: #123; }" }]);
const nestedArchive = await scan("project-files.zip", zip([
  { name: "website/index.html", data: "<!doctype html>" },
  { name: "website/themes/theme-backup.zip", data: nestedZipBytes }
]));
assert.equal(nestedArchive.status, "clean", "browser pre-check does not recursively inspect nested archive contents");

const officeWithEmbeddedArchive = await scan("client-brief.docx", zip([
  { name: "[Content_Types].xml", data: "<Types/>" },
  { name: "word/document.xml", data: "<w:document/>" },
  { name: "word/embeddings/reference.zip", data: nestedZipBytes }
]));
assert.equal(officeWithEmbeddedArchive.status, "clean", "Office Open XML documents are not rejected merely because their package contains ZIP-based embedded content");

const executable = await scan("bad.zip", zip([{ name: "payload.exe", data: "MZ" }]));
assert.equal(executable.status, "clean", "browser pre-check is not the authoritative server-side archive-entry policy");

const traversal = await scan("bad.zip", zip([{ name: "../outside.html", data: "x" }]));
assert.equal(traversal.status, "suspicious", "path traversal should be blocked");

const encrypted = await scan("bad.zip", zip([{ name: "notes.txt", flags: 1 }]));
assert.equal(encrypted.status, "suspicious", "encrypted entries should be blocked");

const bomb = await scan("bad.zip", zip([{ name: "large.txt", data: "x", compressed: 1, uncompressed: 1024 * 1024 }]));
assert.equal(bomb.status, "suspicious", "excessive compression ratio should be blocked");

const malformed = await scan("bad.zip", Buffer.from("PK\\x03\\x04not-a-zip"));
assert.equal(malformed.status, "suspicious", "malformed ZIP should be blocked");

const scriptSource = await scan("setup.ps1", Buffer.from('Write-Output "project setup"'));
assert.equal(scriptSource.status, "clean", "ordinary script source is not blocked by its extension");
const eicarText = await scan("eicar.txt", Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"));
assert.equal(eicarText.status, "clean", "browser structural checks do not make an antivirus verdict, including for the EICAR test string");

const gitignoreFile = await scan(".gitignore", Buffer.from("node_modules/"));
assert.equal(gitignoreFile.status, "clean", "standalone .gitignore dotfile should pass");

const gitMetadataCaseVariant = await scan("repo.zip", zip([{ name: "vendor/.GIT/config", data: "[remote]" }]));
assert.equal(gitMetadataCaseVariant.status, "suspicious", "case-insensitive private Git metadata paths must be blocked");

const gitMetadata = await scan("repo.zip", zip([{ name: ".git/config", data: "[remote]" }]));
assert.equal(gitMetadata.status, "suspicious", "private .git metadata must be blocked from project archives");

const packagedScript = await scan("project.zip", zip([
  { name: "package-delivery.ps1", data: 'Write-Output "prepare project"' },
  { name: "README.md", data: "Project delivery instructions" }
]));
assert.equal(packagedScript.status, "clean", "PowerShell project source inside an archive is not blocked by extension alone");

const largeText = await scan("large-project.txt", Buffer.alloc(17 * 1024 * 1024, 0x61));
assert.equal(largeText.status, "clean", "large text files use bounded browser range pre-checks");
const largeZip = await scan("large-project.zip", zip([{ name: "index.html", data: Buffer.alloc(17 * 1024 * 1024, 0x61) }]));
assert.equal(largeZip.status, "clean", "large ZIP files use bounded central-directory range checks");
const largeGitZip = await scan("large-project.zip", zip([{ name: "vendor/.git/config", data: Buffer.alloc(17 * 1024 * 1024, 0x61) }]));
assert.equal(largeGitZip.status, "suspicious", "large range-checked ZIPs must also reject private Git metadata");

const htmlFile = await scan("index.html", Buffer.from("<!doctype html><html><body>Project brief</body></html>"));
assert.equal(htmlFile.status, "clean", "standalone HTML source should pass the content scanner");
const cssFile = await scan("styles.css", Buffer.from("body { color: #123; }"));
assert.equal(cssFile.status, "clean", "standalone CSS source should pass the content scanner");
const jsFile = await scan("app.js", Buffer.from("console.log('project');"));
assert.equal(jsFile.status, "clean", "standalone JavaScript source should pass the content scanner");
const pythonFile = await scan("main.py", Buffer.from("print('project')"));
assert.equal(pythonFile.status, "clean", "standalone Python source should pass the content scanner");
console.log("file safety tests passed: folder uploads separate intended archive deliverables; Office Open XML package with embedded archive accepted; ordinary nested project ZIP and PowerShell source accepted; private .git metadata blocked; traversal, encryption, zip-bomb and malformed archive blocked");
