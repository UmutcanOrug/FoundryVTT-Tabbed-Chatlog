const encoder = new TextEncoder();
const UTF8 = 0x0800;
const MAX_SIZE = 0xffffffff;
const CRC_TABLE = Uint32Array.from({length: 256}, (_, byte) => {
  for (let bit = 0; bit < 8; bit++) byte = (byte >>> 1) ^ ((byte & 1) ? 0xedb88320 : 0);
  return byte;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

// Write ZIP entries with the standard STORE method. Images and fonts are already compressed.
export async function createZip(files) {
  if (files.size >= 0xffff) throw new Error("Too many files for a ZIP archive");
  const contents = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  const now = new Date();
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);

  function writeEntry(view, start, crc, size, nameSize) {
    view.setUint16(start, 20, true);
    view.setUint16(start + 2, UTF8, true);
    view.setUint16(start + 6, time, true);
    view.setUint16(start + 8, date, true);
    view.setUint32(start + 10, crc, true);
    view.setUint32(start + 14, size, true);
    view.setUint32(start + 18, size, true);
    view.setUint16(start + 22, nameSize, true);
  }

  for (const [name, content] of files) {
    const filename = encoder.encode(name);
    const data = content instanceof Blob ? content : new Blob([content]);
    const local = new DataView(new ArrayBuffer(30));
    const central = new DataView(new ArrayBuffer(46));
    const localSize = local.byteLength + filename.length + data.size;
    directorySize += central.byteLength + filename.length;
    if (offset + localSize + directorySize + 22 >= MAX_SIZE) throw new Error("ZIP exceeds the 4 GiB limit");
    const crc = crc32(new Uint8Array(await data.arrayBuffer()));

    local.setUint32(0, 0x04034b50, true);
    writeEntry(local, 4, crc, data.size, filename.length);
    contents.push(local, filename, data);

    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    writeEntry(central, 6, crc, data.size, filename.length);
    central.setUint32(42, offset, true);
    directory.push(central, filename);
    offset += localSize;
  }

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.size, true);
  end.setUint16(10, files.size, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...contents, ...directory, end], {type: "application/zip"});
}
