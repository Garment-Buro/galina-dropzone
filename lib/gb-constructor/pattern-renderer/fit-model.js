import * as T from './vendor/three.module.js'
import { k52LengthFit, k52LengthParts, k52LengthY } from './k52-length'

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
  geometry.boundingSphere.radius += k52LengthFit.limitMm / 1000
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
  teeth.boundingSphere.radius += k52LengthFit.limitMm / 1000
  zip.add(teeth)
  const stops=[]
  for(const [w,h,d,t] of [[.011,.013,.004,.991],[.007,.023,.007,.971],[.009,.006,.003,.006]]){
    const item=new T.Mesh(new T.BoxGeometry(w,h,.004),metal)
    item.position.copy(curve.getPointAt(t))
    item.position.z+=d
    stops.push({item,y:item.position.y})
    zip.add(item)
  }
  const position=geometry.getAttribute('position').setUsage(T.DynamicDrawUsage)
  return {
    zip,
    setBodyLength(deltaMm) {
      line.forEach(({y},i)=>{
        const height=k52LengthY(y,deltaMm)
        position.setY(i*2,height)
        position.setY(i*2+1,height)
      })
      position.needsUpdate=true
      geometry.computeVertexNormals()
      toothPositions.forEach(({x,y,z},i)=>teeth.setMatrixAt(i,m.makeTranslation(x,k52LengthY(y,deltaMm),z)))
      teeth.instanceMatrix.needsUpdate=true
      for (const {item,y} of stops) item.position.y=k52LengthY(y,deltaMm)
    },
  }
}

export async function loadFitting(maxAnisotropy, { printCoordinates, attachArtwork }){
  const [info,asset]=await Promise.all([fetch(assetUrl('fit-material.json')),fetch(assetUrl('fit-material.bin'))])
  if(!info.ok||!asset.ok)throw Error('Missing K52 asset')
  const {vertices:n,groups,triangles,materials,closure:line}=await info.json()
  const bytes=await asset.arrayBuffer()
  if(bytes.byteLength!==n*24+triangles*6)throw Error('Fit length mismatch')
  const xyz=new Float32Array(bytes,0,n*3),packed=new Int8Array(bytes,n*12,n*4)
  const mesh=new T.BufferGeometry()
  const colors=new Float32Array(n*3), normals=new Float32Array(n*3)
  const lengthMask=new Float32Array(n)
  const sleeveGroups = [[], []]
  let first=0,indexStart=0
  for(const [name,count,indexCount,materialIndex] of groups){
    if(k52LengthParts.has(name)) lengthMask.fill(1,first,first+count)
    for(let i=first;i<first+count;i++){
      const shade=packed[i*4+3]/127
      for(let j=0;j<3;j++){
        colors[i*3+j]=.10+.90*shade**1.65
        normals[i*3+j]=packed[i*4+j]/127
      }
    }
    if (name === 'Sleeve_1' || name === 'Cuff_1') sleeveGroups[0].push([indexStart, indexCount, materialIndex])
    else if (name === 'Sleeve_2' || name === 'Cuff_2') sleeveGroups[1].push([indexStart, indexCount, materialIndex])
    else mesh.addGroup(indexStart,indexCount,materialIndex)
    first+=count
    indexStart+=indexCount
  }
  mesh.setAttribute('position',new T.BufferAttribute(xyz,3))
  mesh.setAttribute('normal',new T.BufferAttribute(normals,3))
  mesh.setAttribute('color',new T.BufferAttribute(colors,3))
  mesh.setAttribute('bodyLengthMask',new T.BufferAttribute(lengthMask,1))
  mesh.setAttribute('uv',new T.BufferAttribute(new Float32Array(bytes,n*16,n*2),2))
  if(printCoordinates.length!==n*3)throw Error('Print UV count does not match the garment')
  mesh.setAttribute('printUv',new T.BufferAttribute(printCoordinates,3))
  mesh.setIndex(new T.BufferAttribute(new Uint16Array(bytes,n*24),1))
  mesh.computeBoundingBox()
  mesh.computeBoundingSphere()
  mesh.boundingSphere.radius += k52LengthFit.limitMm / 1000
  const body=new T.Group()
  const loader=new T.TextureLoader()
  const fabrics=await Promise.all(materials.map(async ({normalMap,normalScale},index)=>{
    const relief=await loader.loadAsync(assetUrl(normalMap))
    relief.flipY=false
    relief.wrapS=relief.wrapT=T.RepeatWrapping
    relief.anisotropy=Math.min(4,maxAnisotropy)
    const material=new T.MeshPhysicalMaterial({
      color:index===0?0x252524:0x1e1e1e,
      roughness:index===0?.89:.82,
      normalMap:relief,
      normalScale:new T.Vector2(normalScale,normalScale),
      specularIntensity:.16,
      sheen:.21,
      sheenRoughness:.82,
      sheenColor:0x696860,
      side:T.DoubleSide,
      vertexColors:true,
    })
    return material
  }))
  const sleeveFabrics = sleeveGroups.map(() => fabrics.map(material => material.clone()))
  attachArtwork(mesh, [...fabrics, ...sleeveFabrics.flat()])
  const { zip, setBodyLength }=closure(line)
  body.add(new T.Mesh(mesh,fabrics),zip)
  sleeveGroups.forEach((ranges, index) => {
    const sleeve = new T.BufferGeometry()
    sleeve.setIndex(mesh.index)
    for (const [name, attribute] of Object.entries(mesh.attributes)) sleeve.setAttribute(name, attribute)
    for (const range of ranges) sleeve.addGroup(...range)
    body.add(new T.Mesh(sleeve, sleeveFabrics[index]))
  })
  body.position.y=-mesh.boundingBox.getCenter(new T.Vector3()).y
  return {
    body,
    setBodyLength,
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
