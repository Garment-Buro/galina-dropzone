import * as T from './vendor/three.module.js'
import { mountStuds } from './studs.js'
import { originalZip } from './finishing'
import { k52Axes } from '../k52-dimensions'
import { k52LengthParts, k52LengthY, k52SleeveFit, k52SleeveWeight, k52WidthX } from './k52-length'

export const assetUrl=name=>'/gb-constructor/k52-preview/'+name

function closure(path){
  const zip=new T.Group()
  const mat=(color)=>new T.MeshStandardMaterial({color,roughness:.55,side:T.DoubleSide})
  const tape=mat(0x101112),metal=mat(0x838182)
  const line=path.map(([x,y,z])=>new T.Vector3(x,y,z+.0032))
  const curve=new T.CatmullRomCurve3(line)
  const geometry=new T.BufferGeometry(),points=[],indices=[]
  line.forEach(({x,y,z},i)=>{
    points.push(x-.006,y,z,x+.006,y,z)
    if(!i)return
    const n=i*2
    indices.push(n-2,n-1,n,n-1,n+1,n)
  })
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  geometry.boundingSphere.radius += k52Axes.lengthMm.limit / 1000
  zip.add(new T.Mesh(geometry,tape))
  const size=Math.round(curve.getLength()/.0017)
  const teeth=new T.InstancedMesh(new T.BoxGeometry(.0036,.0014,.0019),metal,size)
  const m=new T.Matrix4()
  const toothPositions=[]
  for(let i=0;i<size;i++){
    const p=curve.getPointAt(i/size)
    p.x+=i%2?.0012:-.0012
    p.z+=.0011
    toothPositions.push(p)
    teeth.setMatrixAt(i,m.makeTranslation(p.x,p.y,p.z))
  }
  teeth.instanceMatrix.setUsage(T.DynamicDrawUsage)
  teeth.computeBoundingSphere()
  teeth.boundingSphere.radius += k52Axes.lengthMm.limit / 1000
  zip.add(teeth)
  const slider=new T.Group()
  slider.position.copy(curve.getPointAt(.989))
  slider.position.z+=.008
  const bar=new T.Mesh(new T.BoxGeometry(.008,.025,.003),metal)
  bar.position.y=-.012
  const ring=new T.Mesh(new T.TorusGeometry(.012,.0024,10,36),metal)
  ring.position.y=-.012
  const loop=new T.Mesh(new T.TorusGeometry(.006,.0017,10,32),metal)
  loop.scale.y=2.7
  loop.position.y=-.016
  slider.add(bar,ring,loop)
  zip.add(slider)
  const pulls={bar,ring,loop}
  function setZipper({tape:color,teeth,alloy,pull}){
    tape.color.set(color)
    metal.color.set(teeth)
    metal.metalness=alloy==='steel'?.42:alloy==='brass'?.35:.23
    metal.roughness=alloy==='steel'?.25:alloy==='brass'?.38:.62
    if(alloy==='brass')metal.color.multiply(new T.Color(0xffdb9c))
    for(const [key,obj] of Object.entries(pulls))obj.visible=key===pull
  }
  setZipper(originalZip)
  const stops=[{item:slider,x:slider.position.x,y:slider.position.y}]
  for(const [w,h,d,t] of [[.011,.013,.004,.991],[.009,.006,.003,.006]]){
    const item=new T.Mesh(new T.BoxGeometry(w,h,.004),metal)
    item.position.copy(curve.getPointAt(t))
    item.position.z+=d
    stops.push({item,x:item.position.x,y:item.position.y})
    zip.add(item)
  }
  const position=geometry.getAttribute('position').setUsage(T.DynamicDrawUsage)
  return {
    zip, setZipper,
    setDimensions({lengthMm,widthMm}) {
      line.forEach(({x,y},i)=>{
        const height=k52LengthY(y,lengthMm)
        position.setX(i*2,k52WidthX(x-.006,y,widthMm))
        position.setX(i*2+1,k52WidthX(x+.006,y,widthMm))
        position.setY(i*2,height)
        position.setY(i*2+1,height)
      })
      position.needsUpdate=true
      geometry.computeVertexNormals()
      toothPositions.forEach(({x,y,z},i)=>teeth.setMatrixAt(i,m.makeTranslation(k52WidthX(x,y,widthMm),k52LengthY(y,lengthMm),z)))
      teeth.instanceMatrix.needsUpdate=true
      for (const {item,x,y} of stops) {
        item.position.x=k52WidthX(x,y,widthMm)
        item.position.y=k52LengthY(y,lengthMm)
      }
    },
  }
}

export async function loadFitting(maxAnisotropy, { signal, attachArtwork }){
  const load=(name,read)=>fetch(assetUrl(name),{signal}).then(response=>{
    if(!response.ok)throw Error('Missing K52 asset: '+name)
    return response[read]()
  })
  const [{vertices:n,groups,triangles,materials,closure:line},bytes,uvBytes]=await Promise.all([
    load('fit-material.json','json'),load('fit-material.bin','arrayBuffer'),load('panel-uv.bin','arrayBuffer'),
  ])
  signal.throwIfAborted()
  const printCoordinates=new Float32Array(uvBytes)
  if(bytes.byteLength!==n*24+triangles*6)throw Error('Fit length mismatch')
  const xyz=new Float32Array(bytes,0,n*3),packed=new Int8Array(bytes,n*12,n*4)
  const mesh=new T.BufferGeometry()
  const colors=new Float32Array(n*3), normals=new Float32Array(n*3)
  const lengthMask=new Float32Array(n)
  const sleeveLength=new Float32Array(n*3)
  const sleeveGroups = [[], []]
  const groupBounds=new Map()
  let first=0,indexStart=0
  for(const [name,count,indexCount,materialIndex] of groups){
    const bounds=new T.Box3(),point=new T.Vector3()
    for(let i=first;i<first+count;i++)bounds.expandByPoint(point.fromArray(xyz,i*3))
    groupBounds.set(name,bounds)
    if(k52LengthParts.has(name)) lengthMask.fill(1,first,first+count)
    const sleeveSide=name==='Sleeve_1'||name==='Cuff_1'?0:name==='Sleeve_2'||name==='Cuff_2'?1:-1
    for(let i=first;i<first+count;i++){
      const shade=packed[i*4+3]/127
      if(sleeveSide!==-1) {
        const weight=name.startsWith('Cuff')?1:k52SleeveWeight(printCoordinates[i*3+1])
        const direction=k52SleeveFit.directions[sleeveSide]
        for(let axis=0;axis<3;axis++) sleeveLength[i*3+axis]=direction[axis]*weight
      }
      for(let j=0;j<3;j++){
        colors[i*3+j]=.10+.90*shade**1.65
        normals[i*3+j]=packed[i*4+j]/127
      }
    }
    if (sleeveSide !== -1) sleeveGroups[sleeveSide].push([indexStart, indexCount, materialIndex])
    else mesh.addGroup(indexStart,indexCount,materialIndex)
    first+=count
    indexStart+=indexCount
  }
  mesh.setAttribute('position',new T.BufferAttribute(xyz,3))
  mesh.setAttribute('normal',new T.BufferAttribute(normals,3))
  mesh.setAttribute('color',new T.BufferAttribute(colors,3))
  mesh.setAttribute('bodyLengthMask',new T.BufferAttribute(lengthMask,1))
  mesh.setAttribute('sleeveLengthVector',new T.BufferAttribute(sleeveLength,3))
  mesh.setAttribute('uv',new T.BufferAttribute(new Float32Array(bytes,n*16,n*2),2))
  if(printCoordinates.length!==n*3)throw Error('Print UV count does not match the garment')
  mesh.setAttribute('printUv',new T.BufferAttribute(printCoordinates,3))
  mesh.setIndex(new T.BufferAttribute(new Uint16Array(bytes,n*24),1))
  mesh.computeBoundingBox()
  mesh.computeBoundingSphere()
  const shapeMargin = (k52Axes.lengthMm.limit + k52Axes.sleeveMm.limit + k52Axes.widthMm.limit / 2) / 1000
  mesh.boundingSphere.radius += shapeMargin
  const body=new T.Group()
  // Keep the material/shader, UVs and vertex normals identical. A zero-intensity
  // neutral normal map lets geometry draw before the large optional fabric maps.
  const neutral=new T.DataTexture(new Uint8Array([128,128,255,255]),1,1)
  neutral.needsUpdate=true
  const fabrics=materials.map((_,index)=>new T.MeshPhysicalMaterial({
      color:index===0?0x252524:0x1e1e1e,
      roughness:index===0?.89:.82,
      normalMap:neutral,
      normalScale:new T.Vector2(0,0),
      specularIntensity:.16,
      sheen:.21,
      sheenRoughness:.82,
      sheenColor:0x696860,
      side:T.DoubleSide,
      vertexColors:true,
    }))
  const sleeveFabrics = sleeveGroups.map(() => fabrics.map(material => material.clone()))
  const reliefMaterials=[fabrics,...sleeveFabrics]
  let reliefStarted=false,reliefDisposed=false,reliefReady=false,reliefAt
  let reliefStrength = 1
  let reliefFade = 0
  function applyRelief() {
    for (const group of reliefMaterials) materials.forEach(({normalScale},index) => {
      group[index].normalScale.setScalar(normalScale * reliefFade * reliefStrength)
    })
  }
  function startRelief(request){
    if(reliefStarted || reliefDisposed || signal.aborted) return
    reliefStarted=true
    const loader=new T.TextureLoader()
    // Set both materials together, or keep the unobtrusive fallback on failure.
    void Promise.allSettled(materials.map(({normalMap})=>loader.loadAsync(assetUrl(normalMap)))).then(results=>{
      if(reliefDisposed || signal.aborted || results.some(result=>result.status!=='fulfilled')){
        for(const result of results) if(result.status==='fulfilled') result.value.dispose()
        return
      }
      results.forEach(({value:texture},index)=>{
        texture.flipY=false
        texture.wrapS=texture.wrapT=T.RepeatWrapping
        texture.anisotropy=Math.min(4,maxAnisotropy)
        for(const group of reliefMaterials) group[index].normalMap=texture
      })
      neutral.dispose()
      reliefReady=true
      request()
    })
  }
  function updateRelief(now,reducedMotion){
    if(!reliefReady) return false
    reliefAt ??= now
    const progress=reducedMotion?1:Math.min(1,(now-reliefAt)/170)
    reliefFade = progress * progress * (3 - 2 * progress)
    applyRelief()
    if(progress===1) reliefReady=false
    return reliefReady
  }
  attachArtwork(mesh, [...fabrics, ...sleeveFabrics.flat()])
  const { zip, setDimensions, setZipper }=closure(line)
  body.add(new T.Mesh(mesh,fabrics),zip)
  sleeveGroups.forEach((ranges, index) => {
    const sleeve = new T.BufferGeometry()
    sleeve.setIndex(mesh.index)
    for (const [name, attribute] of Object.entries(mesh.attributes)) sleeve.setAttribute(name, attribute)
    for (const range of ranges) sleeve.addGroup(...range)
    sleeve.boundingSphere=mesh.boundingSphere.clone()
    body.add(new T.Mesh(sleeve, sleeveFabrics[index]))
  })
  body.position.y=-mesh.boundingBox.getCenter(new T.Vector3()).y
  return {
    body, setZipper, setStuds:mountStuds(body,mesh),
    regionBounds(part,angle,dimensions){
      const names=part===0?['Back','Waistband']:part<3?['Front_R','Front_L','Pocket_R','Pocket_L','Waistband']:part===3?['Sleeve_1','Cuff_1']:['Sleeve_2','Cuff_2']
      const result=new T.Box3(),rotation=new T.Matrix4().makeRotationY(angle)
      for(const name of names){
        const source=groupBounds.get(name);if(!source)continue
        const box=source.clone()
        if(k52LengthParts.has(name)){
          const d=Math.max(0,dimensions.lengthMm)/1000,w=Math.abs(dimensions.widthMm)/2000
          box.min.y-=d;box.min.x-=w;box.max.x+=w
        }else{
          const d=Math.abs(dimensions.sleeveMm)/1000
          box.min.y-=d;box.min.x-=d*.12;box.max.x+=d*.12;box.min.z-=d*.12;box.max.z+=d*.12
        }
        box.translate(body.position);box.applyMatrix4(rotation);result.union(box)
      }
      return result
    },
    setDimensions,
    setFabric({ color, relief, finish = "base" }) {
      // Illustrative surface response only. Weight and composition have no physics model.
      const brushed = finish === "brushed"
      for (const group of reliefMaterials) group.forEach((material, index) => {
        material.color.set(color ?? (index === 0 ? 0x222325 : 0x1c1c1d))
        material.roughness = finish === "wash" ? .97 : index === 0 ? .89 : .82
        material.sheen = brushed ? .44 : finish === "vintage" ? .19 : .14
        material.sheenColor.set(brushed ? 0x918b82 : 0x787777)
        if (finish === "wash") material.color.lerp(new T.Color(0x98989b), .15)
        if (finish === "vintage") material.color.lerp(new T.Color(0xa1866c), .12)
        if (brushed) material.color.multiplyScalar(.88)
        if (color && index !== 0) material.color.multiplyScalar(.84)
      })
      reliefStrength = relief * (brushed ? 2.45 : finish === "wash" ? 1.8 : 1.3)
      applyRelief()
    },
    startRelief,
    updateRelief,
    disposeRelief(){ reliefDisposed=true },
    inspectSleeve(side) {
      sleeveFabrics.forEach((materials, index) => {
        const ghost = side === index + 1
        for (const material of materials) {
          if (material.transparent === ghost) continue
          material.transparent = ghost
          material.depthWrite = !ghost
          material.forceSinglePass = ghost
          material.opacity = ghost ? .16 : 1
          material.needsUpdate = true
        }
      })
    },
  }
}
