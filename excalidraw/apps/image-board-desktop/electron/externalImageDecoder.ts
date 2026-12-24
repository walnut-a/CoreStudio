import { WebContentsView } from "electron";
import { IMAGE_MIME_BY_EXT } from "../kernel/fsSafe";

// Decode in a sandboxed renderer, never on the editor or main process thread.
const decodeExpression = (data: string, mimeType: string) => `
(async () => {
 const raw=atob(${JSON.stringify(data)}), mime=${JSON.stringify(mimeType)};
 const embeddedImageMimes=${JSON.stringify(
   Object.values(IMAGE_MIME_BY_EXT).filter(
     (candidate) => candidate !== "image/svg+xml",
   ),
 )};
 const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
 if(mime==='image/png' && (raw.slice(1,4)!=='PNG'||raw.slice(-8,-4)!=='IEND')) throw Error('PNG 文件不完整。');
 if(mime==='image/jpeg' && (bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)) throw Error('JPEG 文件不完整。');
 if(mime==='image/webp' && (raw.slice(0,4)!=='RIFF'||raw.slice(8,12)!=='WEBP'||new DataView(bytes.buffer).getUint32(4,true)+8!==bytes.length)) throw Error('WebP 文件不完整。');
 if(mime==='image/svg+xml') {
  const text=new TextDecoder().decode(bytes), doc=new DOMParser().parseFromString(text,'image/svg+xml');
  if(doc.querySelector('parsererror,script,foreignObject')||doc.documentElement.localName!=='svg'||/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('SVG 格式无效或含有不支持的活动内容。');
  const sw=parseFloat(doc.documentElement.getAttribute('width')),sh=parseFloat(doc.documentElement.getAttribute('height')); if(sw>0&&sh>0&&sw*sh>64000000)throw Error('SVG 超过 6400 万像素限制。');
  for(const element of doc.querySelectorAll('*')) for(const attribute of element.attributes) {
   if(/^on/i.test(attribute.name)||(/href$/i.test(attribute.name)&&attribute.value&&!attribute.value.startsWith('#')&&!embeddedImageMimes.some(type=>attribute.value.toLowerCase().startsWith('data:'+type+';base64,')))||/url\\(\\s*[^#]/i.test(attribute.value)) throw Error('SVG 不能依赖外部内容。');
  }
  if(/@import|url\\(\\s*[^#]/i.test(text)) throw Error('SVG 不能依赖外部内容。');
 }
 const url=URL.createObjectURL(new Blob([bytes],{type:mime}));
 try {
  const img=new Image();img.src=url;await img.decode();
  const width=img.naturalWidth,height=img.naturalHeight;
  if(!width||!height||width*height>64000000)throw Error('图片尺寸无效或超过 6400 万像素限制。');
  return {width,height};
 } finally {URL.revokeObjectURL(url);}
})()`;

export async function decodeExternalImage(buffer: Buffer, mimeType: string) {
  const worker = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  }).webContents;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        await worker.loadURL(
          "data:text/html," +
            encodeURIComponent(
              `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob: data:">`,
            ),
        );
        return (await worker.executeJavaScript(
          decodeExpression(buffer.toString("base64"), mimeType),
        )) as { width: number; height: number };
      })(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("图片解码超时")), 15000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
    if (!worker.isDestroyed()) worker.close();
  }
}
