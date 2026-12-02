import { crc32, inflateSync } from 'node:zlib';

const SIGNATURE=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
// Samples per pixel for each PNG colour type, bit depths Wanderer accepts.
const channels={0:1,2:3,3:1,4:2,6:4};
export class ImageError extends Error{constructor(message){super(message);this.name='ImageError';}}

/**
 * Full PNG validation, not just the signature: chunk structure and checksums, header values,
 * a pixel-count cap, and a real decompression of the image data to the exact expected size.
 * Interlaced files are rejected (ComfyUI does not produce them). Returns {width,height,alpha,bytes}.
 */
export function validatePng(buffer,{maxBytes=64*1024*1024,maxPixels=16_000_000,maxSide=4096,expect=null}={}){
  if(!Buffer.isBuffer(buffer)||buffer.length<57)throw new ImageError('The image is empty or truncated.');
  if(buffer.length>maxBytes)throw new ImageError('The image file is larger than the allowed size.');
  if(!buffer.subarray(0,8).equals(SIGNATURE))throw new ImageError('The file is not a PNG image.');
  let at=8,header=null,end=false;const data=[];
  while(at<buffer.length){
    if(at+12>buffer.length)throw new ImageError('The PNG is truncated.');
    const length=buffer.readUInt32BE(at);
    if(length>buffer.length-at-12)throw new ImageError('The PNG has an invalid chunk length.');
    const type=buffer.toString('latin1',at+4,at+8);
    const body=buffer.subarray(at+8,at+8+length);
    const checksum=buffer.readUInt32BE(at+8+length);
    if(crc32(buffer.subarray(at+4,at+8+length))!==checksum)throw new ImageError('The PNG is corrupted (checksum mismatch).');
    if(!header){
      if(type!=='IHDR'||length!==13)throw new ImageError('The PNG header is missing.');
      header={width:body.readUInt32BE(0),height:body.readUInt32BE(4),depth:body[8],color:body[9],compression:body[10],filter:body[11],interlace:body[12]};
    }else if(type==='IDAT')data.push(body);
    else if(type==='IEND'){end=true;at+=12;break;}
    at+=12+length;
  }
  if(!header||!end)throw new ImageError('The PNG is incomplete.');
  if(at!==buffer.length)throw new ImageError('The PNG has unexpected trailing data.');
  const {width,height,depth,color}=header;
  if(!width||!height||width>maxSide||height>maxSide||width*height>maxPixels)throw new ImageError(`The image dimensions (${width}×${height}) are outside the allowed limits.`);
  if(!(color in channels)||![8,16].includes(depth)&&color!==3)throw new ImageError('Unsupported PNG colour format.');
  if(header.compression!==0||header.filter!==0||header.interlace!==0)throw new ImageError('Unsupported PNG compression, filter or interlacing.');
  if(!data.length)throw new ImageError('The PNG has no image data.');
  const rowBytes=Math.ceil(width*channels[color]*depth/8),expected=(rowBytes+1)*height;
  let raw;
  try{raw=inflateSync(Buffer.concat(data),{maxOutputLength:expected+1});}
  catch{throw new ImageError('The PNG image data cannot be decoded.');}
  if(raw.length!==expected)throw new ImageError('The PNG image data has the wrong size.');
  for(let row=0;row<height;row++)if(raw[row*(rowBytes+1)]>4)throw new ImageError('The PNG has an invalid scanline filter.');
  if(expect&&(width!==expect.width||height!==expect.height))
    throw new ImageError(`The image is ${width}×${height}, not the requested ${expect.width}×${expect.height}.`);
  return {width,height,alpha:color===4||color===6,bytes:buffer.length};
}
