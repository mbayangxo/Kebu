type Shape={vertices:number[][];faces:number[][]};
export function stage(el:HTMLCanvasElement,model:Shape){
 const g=el.getContext("webgl",{alpha:true,antialias:true});
 if(!g)return;
 const program=g.createProgram(),buf=g.createBuffer();
 if(!program||!buf)throw Error();
 const dispose=()=>{g.deleteBuffer(buf);g.deleteProgram(program)};
 function shader(type:number,source:string){
 const s=g!.createShader(type);if(!s)throw Error();
 g!.shaderSource(s,source);g!.compileShader(s);g!.attachShader(program!,s);g!.deleteShader(s);
 }
 shader(g.VERTEX_SHADER,`attribute vec3 pos,normal;
 uniform vec4 camera;
 varying vec3 N,P;
 void main(){
 vec2 a=cos(camera.xy),b=sin(camera.xy);
 mat3 R=mat3(1.,0.,0.,0.,a.y,b.y,0.,-b.y,a.y)*mat3(a.x,0.,-b.x,0.,1.,0.,b.x,0.,a.x);
 P=R*pos;N=R*normal;
 float d=3.3-P.z;
 gl_Position=vec4(P.xy*2.85*camera.z+vec2(0.,camera.w*d),1.5*d-5.,d);
 }`);
 shader(g.FRAGMENT_SHADER,`precision mediump float;
 varying vec3 N,P;
 uniform float power;
 void main(){
 vec3 v=normalize(vec3(0.,0.,3.3)-P);
 vec3 n=normalize(N);
 if(dot(n,v)<0.)n=-n;
 vec3 l=normalize(vec3(-.7,.85,.6));
 float key=max(dot(n,l),0.);
 float rim=pow(1.-max(0.,dot(n,v)),3.);
 float spec=pow(max(dot(normalize(v+l),n),0.),42.);
 vec3 c=vec3(.95,.67,.34)*(.08+power*key)+power*(vec3(.42,.63,1.)*rim+vec3(1.,.93,.83)*spec);
 gl_FragColor=vec4(sqrt(c),1.);
 }`);
 g.linkProgram(program);
 if(!g.getProgramParameter(program,g.LINK_STATUS)){dispose();throw Error()}
 g.useProgram(program);g.enable(g.DEPTH_TEST);
 const data:number[]=[];
 for(const face of model.faces){
 const [a,b,c]=face.map(i=>model.vertices[i]);
 const [x,y,z]=b.map((v,i)=>v-a[i]),[p,q,r]=c.map((v,i)=>v-a[i]);
 const normal=[y*r-z*q,z*p-x*r,x*q-y*p],len=Math.hypot(...normal);
 if(len)for(const pt of [a,b,c])data.push(...pt,...normal.map(v=>v/len));
 }
 g.bindBuffer(g.ARRAY_BUFFER,buf);g.bufferData(g.ARRAY_BUFFER,new Float32Array(data),g.STATIC_DRAW);
 ["pos","normal"].forEach((s,i)=>{const loc=g.getAttribLocation(program,s);g.enableVertexAttribArray(loc);g.vertexAttribPointer(loc,3,g.FLOAT,false,24,i*12)});
 const cam=g.getUniformLocation(program,"camera"),power=g.getUniformLocation(program,"power");
 return {dispose,draw(yaw:number,tilt:number,zoom:number,lift:number,light:number){
 g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);g.uniform4f(cam,yaw,tilt,zoom,lift);
 g.uniform1f(power,light/70);g.drawArrays(g.TRIANGLES,0,data.length/6);
 }};
}