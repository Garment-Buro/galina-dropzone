import * as T from './vendor/three.module.js'
import { globalPoints } from './finishing'
import { k52WidthX, k52LengthY } from './k52-length'
import { MAX_LAYERS } from './layout'

// Index the existing panel UV triangles once, without changing the fitting's UV data.
function indexPanels(geometry) {
  const cells=new Map(), uv=geometry.attributes.printUv, indices=geometry.index.array
  const grid=value=>Math.floor(value/32)
  const key=(part,x,y)=>part*4096+y*64+x
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2],part=uv.getZ(a)
    if(part<0)continue
    const ax=uv.getX(a),ay=uv.getY(a),bx=uv.getX(b),by=uv.getY(b),cx=uv.getX(c),cy=uv.getY(c)
    const maxX=grid(Math.max(ax,bx,cx)),maxY=grid(Math.max(ay,by,cy))
    for(let x=grid(Math.min(ax,bx,cx));x<=maxX;x++)for(let y=grid(Math.min(ay,by,cy));y<=maxY;y++){
      const id=key(part,x,y)
      if(!cells.has(id))cells.set(id,[])
      cells.get(id).push(i)
    }
  }
  return (part,{x,y})=>{
    if(x<0||y<0)return
    for(const i of cells.get(key(part,grid(x),grid(y)))??[]){
      const a=indices[i],b=indices[i+1],c=indices[i+2]
      const ax=uv.getX(a),ay=uv.getY(a)
      const bx=uv.getX(b)-ax,by=uv.getY(b)-ay,cx=uv.getX(c)-ax,cy=uv.getY(c)-ay
      const area=bx*cy-cx*by
      if(Math.abs(area)<1e-6)continue
      const u=((x-ax)*cy-(y-ay)*cx)/area,v=(bx*(y-ay)-by*(x-ax))/area
      if(u>=0&&v>=0&&u+v<=1)return [[a,1-u-v],[b,u],[c,v]]
    }
  }
}

export function mountStuds(body,geometry){
  const { position,normal,bodyLengthMask,sleeveLengthVector }=geometry.attributes
  const cap=new T.SphereGeometry(1,14,9)
  const material=new T.MeshStandardMaterial({roughness:.27,metalness:.48})
  const studs=new T.InstancedMesh(cap,material,MAX_LAYERS*128)
  studs.count=0
  studs.visible=false
  studs.frustumCulled=false
  body.add(studs)
  const up=new T.Vector3(0,0,1),p=new T.Vector3(),n=new T.Vector3(),v=new T.Vector3()
  const transform=new T.Object3D(),color=new T.Color()
  let locate
  return (layers,{lengthMm,widthMm,sleeveMm})=>{
    studs.count=0
    for(const art of layers){
      if(art.mark?.tool.kind!=='rivets')continue
      locate??=indexPanels(geometry)
      const { diameter,color:finish }=art.mark.tool
      const radius=diameter*.0005
      color.set(finish)
      for(const point of globalPoints(art,art.mark.stamps)){
        const hit=locate(art.part,point)
        if(!hit)continue
        p.set(0,0,0); n.set(0,0,0)
        for(const [i,t] of hit){
          // Mirror the vertex displacement in engine.js, then interpolate on the fitted triangle.
          v.fromBufferAttribute(position,i)
          v.x=k52WidthX(v.x,v.y,widthMm)
          if(bodyLengthMask.getX(i))v.y=k52LengthY(v.y,lengthMm)
          p.addScaledVector(v,t)
          p.addScaledVector(v.fromBufferAttribute(sleeveLengthVector,i),t*sleeveMm*.001)
          n.addScaledVector(v.fromBufferAttribute(normal,i),t)
        }
        n.normalize()
        transform.position.copy(p).addScaledVector(n,.0006)
        transform.quaternion.setFromUnitVectors(up,n)
        transform.scale.set(radius,radius,radius*.48)
        transform.updateMatrix()
        studs.setColorAt(studs.count,color)
        studs.setMatrixAt(studs.count++,transform.matrix)
      }
    }
    studs.visible=studs.count>0
    if(studs.visible){
      studs.instanceMatrix.needsUpdate=true
      studs.instanceColor.needsUpdate=true
    }
  }
}
