import {mediaCapability,type MediaCapability} from "./media-generation-contract";
const limits={image:25*1024*1024,video:200*1024*1024,model:25*1024*1024,audio:50*1024*1024};
const ascii=(b:Uint8Array,start:number,end:number)=>String.fromCharCode(...b.subarray(start,end));
export function validateMediaOutput(capability:MediaCapability,bytes:Uint8Array,mime:string){
 mediaCapability.parse(capability);
 const kind=capability==="image-to-3d"?"model":capability==="audio"?"audio":capability.endsWith("-video")?"video":"image";
 if(bytes.length<12||bytes.length>limits[kind])throw new Error("Invalid media size");
 const png=[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
 const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const webp=ascii(bytes,0,4)==="RIFF"&&ascii(bytes,8,12)==="WEBP";
 const mp4=ascii(bytes,4,8)==="ftyp";
 const glb=ascii(bytes,0,4)==="glTF"&&new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(4,true)===2&&new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(8,true)===bytes.length;
 const wav=ascii(bytes,0,4)==="RIFF"&&ascii(bytes,8,12)==="WAVE";
 const valid=kind==="image"?((mime==="image/png"&&png)||(mime==="image/jpeg"&&jpeg)||(mime==="image/webp"&&webp)):kind==="video"?mime==="video/mp4"&&mp4:kind==="model"?mime==="model/gltf-binary"&&glb:mime==="audio/wav"&&wav;
 if(!valid)throw new Error("Generated media type does not match capability or file signature");
 return {kind,mime,byteLength:bytes.length};
}
// Signature screening is only the first gate. Decode media and run the existing
// full GLB validator before persistence; never trust provider URLs or metadata.
