precision mediump float;
/** @resolution */
uniform vec2 u_resolution;
/** @label Background @mipmap */
uniform sampler2D u_background;
/** @label Refraction @default 0.12 @range 0.0, 0.3 */
uniform float u_bend;
/** @label Pressed @default 0.0 @range 0.0, 1.0 */
uniform float u_pressed;
void main(){
 vec2 uv=gl_FragCoord.xy/u_resolution;
 vec2 p=uv*2.0-1.0;
 float r=length(p);
 float edge=smoothstep(0.55,1.0,r);
 vec2 q=uv-p*(0.025+u_bend*edge);
 vec2 d=vec2(0.004,0.0)*edge;
 vec3 c=vec3(texture2D(u_background,q+d).r,texture2D(u_background,q).g,texture2D(u_background,q-d).b);
 c=mix(c,vec3(1.0),0.10+0.12*u_pressed);
 float rim=smoothstep(0.86,0.99,r);
 float light=pow(max(0.0,dot(normalize(p+vec2(0.001)),normalize(vec2(-0.7,0.8)))),5.0);
 c+=rim*(0.07+0.38*light);
 float a=1.0-smoothstep(0.965,1.0,r);
 gl_FragColor=vec4(c*a,a);
}