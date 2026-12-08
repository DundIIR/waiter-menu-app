precision mediump float;
/** @resolution */
uniform vec2 u_resolution;
/** @label Background @mipmap */
uniform sampler2D u_background;
void main(){
 vec2 uv=gl_FragCoord.xy/u_resolution;
 float h=u_resolution.y;
 vec2 p=(gl_FragCoord.xy-u_resolution*0.5)/(h*0.5);
 float straight=max(u_resolution.x/h-1.0,0.0);
 vec2 q=vec2(max(abs(p.x)-straight,0.0),p.y);
 float r=length(q);
 vec2 normal=normalize(vec2(q.x*sign(p.x),q.y)+vec2(0.0001));
 float edge=smoothstep(0.55,1.0,r);
 vec2 sampleUV=uv-normal*(0.6+3.0*edge)/u_resolution;
 vec2 chroma=normal*0.15*edge/u_resolution;
 vec3 c=vec3(texture2D(u_background,sampleUV+chroma).r,texture2D(u_background,sampleUV).g,texture2D(u_background,sampleUV-chroma).b);
 c=mix(c,vec3(1.0),0.10);
 float light=pow(max(0.0,dot(normal,normalize(vec2(-0.7,0.8)))),5.0);
 c+=smoothstep(0.87,1.0,r)*(0.06+light*0.30);
 float a=1.0-smoothstep(1.0-2.0/h,1.0,r);
 gl_FragColor=vec4(c*a,a);
}