import * as T from './vendor/three.module.js'
import { assetUrl, loadFitting } from './fit-model.js'
import { clamp, MAX_LAYERS } from './layout'
import { baseK52Dimensions, k52Axes, sameK52Dimensions } from '../k52-dimensions'
import { k52LengthFit, k52SleeveFit, k52WidthFit } from './k52-length'
import { k52SleeveProjectionOrder } from './k52-sleeve-projection'
import {decayStep,motionSample,releaseVelocity,updateMotion} from './gesture-motion'

const views = [
  { angle: Math.PI, x: 0, y: 0, zoom: 1 },
  { angle: .11, x: -.014, y: -.008, zoom: 1.01 },
  { angle: -.11, x: .014, y: -.008, zoom: 1.01 },
  { angle: 1.42, x: 0, y: -.01, zoom: 1.015 },
  { angle: -1.42, x: 0, y: -.01, zoom: 1.015 },
  { angle: 0, x: 0, y: -.09, zoom: 1.56 }, // center front
  { angle: 0, x: 0, y: .182, zoom: 3.65 }, // puller
]

function mapSeam(x, y, seam) {
  const { points, sign } = seam
  let low = 0, high = points.length - 1
  while (high - low > 1) {
    const middle = Math.floor((high + low) / 2)
    if (points[middle][1] > y) high = middle
    else low = middle
  }
  const [tx, ty, sx, sy] = points[low]
  const [tx1, ty1, sx1, sy1] = points[high]
  const t = (y - ty) / (ty1 - ty)
  return [sx + (sx1 - sx) * t + sign * (x - (tx + (tx1 - tx) * t)), sy + (sy1 - sy) * t]
}

function createArtworkPass(seams) {
  // A move changes uniforms only. Pixel uploads happen when an artwork image changes.
  const atlas = document.createElement('canvas')
  const cell = 512
  atlas.width = cell * 4
  atlas.height = cell * 2
  const ctx = atlas.getContext('2d')
  const texture = new T.CanvasTexture(atlas)
  texture.colorSpace = T.SRGBColorSpace
  texture.flipY = false
  texture.minFilter = T.LinearFilter
  texture.generateMipmaps = false
  const slots = new Array(MAX_LAYERS).fill(null)
  const vectors = () => Array.from({ length: MAX_LAYERS }, () => new T.Vector4())
  const uniforms = {
    bodyLengthMm: { value: 0 },
    bodyWidthMm: { value: 0 },
    sleeveLengthMm: { value: 0 },
    sleeveCap: { value: k52SleeveProjectionOrder.map(() => new T.Vector4(0, 1, 0, 0)) },
    sleeveLengthRange: { value: k52SleeveProjectionOrder.map(() => new T.Vector2(k52SleeveFit.patternStartMm, k52SleeveFit.patternEndMm)) },
    sleeveBicep: { value: k52SleeveProjectionOrder.map(() => new T.Vector4(0, 0, 1, 2)) },
    sleeveBicepFactor: { value: new T.Vector2(0, 0) },
    printAtlas: { value: texture },
    printCount: { value: 0 },
    printPlacement: { value: vectors() },
    printTransform: { value: vectors() },
    printRect: { value: vectors() },
    wearLayer: { value: new Float32Array(MAX_LAYERS) },
    sideLimits: {
      value: seams.map(({ points }) => new T.Vector2(points[0][1], points.at(-1)[1])),
    },
  }

  function attach(geometry, materials) {
    const coordinates = geometry.getAttribute('printUv').array
    const mapped = new Float32Array((coordinates.length / 3) * 4)
    for (let i = 0; i < coordinates.length / 3; i++) {
      const x = coordinates[i * 3], y = coordinates[i * 3 + 1], part = coordinates[i * 3 + 2]
      for (const seam of seams) {
        if (seam.target === part) mapped.set(mapSeam(x, y, seam), i * 4 + (seam.source === 2 ? 2 : 0))
      }
    }
    geometry.setAttribute('wrapUv', new T.BufferAttribute(mapped, 4))

    for (const material of materials) {
      material.customProgramCacheKey = () => 'k52-artwork-fit'
      material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = `
          uniform float bodyLengthMm;
          uniform float bodyWidthMm;
          uniform float sleeveLengthMm;
          attribute float bodyLengthMask;
          attribute vec3 sleeveLengthVector;
          attribute vec3 printUv;
          attribute vec4 wrapUv;
          varying vec3 vPattern;
          varying vec4 vWrap;
        ` + shader.vertexShader.replace(
          '#include <uv_vertex>',
          '#include <uv_vertex>\nvPattern = printUv; vWrap = wrapUv;',
        ).replace('#include <beginnormal_vertex>', `
          #include <beginnormal_vertex>
          float lengthSpan = ${k52LengthFit.topY} - ${k52LengthFit.bottomY};
          float lengthT = clamp((${k52LengthFit.topY} - position.y) / lengthSpan, 0.0, 1.0);
          float lengthMeters = bodyLengthMm * 0.001 * bodyLengthMask;
          objectNormal.y /= 1.0 + lengthMeters * 6.0 * lengthT * (1.0 - lengthT) / lengthSpan;
        `).replace('#include <begin_vertex>', `
          #include <begin_vertex>
          transformed.y -= lengthMeters * lengthT * lengthT * (3.0 - 2.0 * lengthT);
          float widthX = smoothstep(0.0, ${k52WidthFit.fullAtX}, abs(position.x));
          float widthY = 1.0 - smoothstep(${k52WidthFit.bottomY}, ${k52WidthFit.topY}, position.y);
          transformed.x += sign(position.x) * bodyWidthMm * 0.0005 * widthX * widthY;
          transformed += sleeveLengthMm * 0.001 * sleeveLengthVector;
        `)
        shader.fragmentShader = `
          uniform float bodyLengthMm;
          uniform float bodyWidthMm;
          uniform float sleeveLengthMm;
          uniform vec4 sleeveCap[2];
          uniform vec2 sleeveLengthRange[2];
          uniform vec4 sleeveBicep[2];
          uniform vec2 sleeveBicepFactor;
          uniform sampler2D printAtlas;
          uniform int printCount;
          uniform vec4 printPlacement[${MAX_LAYERS}];
          uniform vec4 printTransform[${MAX_LAYERS}];
          uniform vec4 printRect[${MAX_LAYERS}];
          uniform float wearLayer[${MAX_LAYERS}];
          uniform vec2 sideLimits[4];
          varying vec3 vPattern;
          varying vec4 vWrap;
          vec2 k52PatternPosition(vec2 point, int part) {
            if (part > 2) {
              int index = part - 3;
              vec4 cap = sleeveCap[index];
              vec2 range = sleeveLengthRange[index];
              float depth = max(cap.x - point.y, 0.0);
              point.x += cap.w * clamp(depth / cap.y, 0.0, 1.0);
              point.y -= cap.z * depth;
              point.y += sleeveLengthMm * clamp((point.y - range.x) / (range.y - range.x), 0.0, 1.0);
              vec4 bicep = sleeveBicep[index];
              float t = clamp(min((point.y - bicep.y) / (bicep.z - bicep.y), (bicep.w - point.y) / (bicep.w - bicep.z)), 0.0, 1.0);
              point.x += (point.x - bicep.x) * sleeveBicepFactor[index] * t * t * (3.0 - 2.0 * t);
            } else {
              float axis = part == 2 ? 0.0 : ${k52WidthFit.flatBackMm / 2};
              float widthT = smoothstep(${k52WidthFit.patternStartMm}, ${k52WidthFit.patternEndMm}, point.y);
              point.x += bodyWidthMm * ((point.x - axis) / ${k52WidthFit.flatBackMm}) * widthT;
              point.y += bodyLengthMm * clamp((point.y - ${k52LengthFit.patternStartMm}) /
                (${k52LengthFit.patternEndMm} - ${k52LengthFit.patternStartMm}), 0.0, 1.0);
            }
            return point;
          }
        ` + shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          float localWear = 0.0;
          if (!gl_FrontFacing) diffuseColor.rgb *= 0.48;
          else if (vPattern.z >= 0.0) {
            int panel = int(floor(vPattern.z + 0.5));
            for (int i = 0; i < ${MAX_LAYERS}; ++i) {
              if (i >= printCount) break;
              vec4 transform = printTransform[i];
              int source = int(transform.z);
              vec2 coordinate = vPattern.xy;
              if (source != panel) {
                if (transform.w < 0.5) continue;
                int side = -1;
                if (panel == 0 && source == 1) side = 0;
                if (panel == 1 && source == 0) side = 1;
                if (panel == 0 && source == 2) side = 2;
                if (panel == 2 && source == 0) side = 3;
                if (side < 0 || coordinate.y < sideLimits[side].x || coordinate.y > sideLimits[side].y) continue;
                coordinate = side == 2 ? vWrap.zw : vWrap.xy;
              }
              vec4 placement = printPlacement[i];
              vec2 center = transform.w < 0.0 ? placement.xy : k52PatternPosition(placement.xy, source);
              vec2 offset = k52PatternPosition(coordinate, source) - center;
              vec2 rotated = vec2(dot(offset, transform.xy), dot(offset, vec2(-transform.y, transform.x)));
              vec2 uv = rotated / placement.zw + vec2(0.5);
              if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)))) {
                vec4 rect = printRect[i];
                vec4 ink = texture2D(printAtlas, rect.xy + uv * rect.zw);
                if (wearLayer[i] > 0.0) {
                  // Wear lightens the existing dyed fibre, rather than sticking
                  // a beige decal on top. Preserve the fabric's normal map.
                  float amount = ink.a * wearLayer[i];
                  float luma = dot(diffuseColor.rgb, vec3(0.2126,0.7152,0.0722));
                  vec3 lifted = mix(diffuseColor.rgb, vec3(max(luma,0.24)), 0.66);
                  diffuseColor.rgb = mix(diffuseColor.rgb, lifted, amount);
                  localWear = max(localWear, amount);
                } else {
                  diffuseColor.rgb = mix(diffuseColor.rgb, ink.rgb * mix(0.7, 1.0, vColor.r), ink.a);
                }
              }
            }
          }
        `).replace('#include <roughnessmap_fragment>', `
          #include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 1.0, localWear * 0.42);
        `)
      }
    }
  }

  function update(layers) {
    const ids = new Set(layers.map(({ id }) => id))
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] && !ids.has(slots[i].id)) slots[i] = null
    }
    uniforms.printCount.value = layers.length
    layers.forEach((art, layerIndex) => {
      let slot = slots.findIndex(entry => entry?.id === art.id)
      if (slot < 0) slot = slots.indexOf(null)
      if (slots[slot]?.image !== art.image) {
        const x = (slot % 4) * cell, y = Math.floor(slot / 4) * cell
        const scale = (cell - 8) / Math.max(art.image.width, art.image.height)
        const w = Math.max(1, Math.round(art.image.width * scale))
        const h = Math.max(1, Math.round(art.image.height * scale))
        ctx.clearRect(x, y, cell, cell)
        ctx.drawImage(art.image, x + 4, y + 4, w, h)
        slots[slot] = {
          id: art.id,
          image: art.image,
          rect: new T.Vector4((x + 4.5) / atlas.width, (y + 4.5) / atlas.height,
            (w - 1) / atlas.width, (h - 1) / atlas.height),
        }
        texture.needsUpdate = true
      }
      const angle = art.angle * Math.PI / 180
      uniforms.printPlacement.value[layerIndex].set(art.x, art.y, art.width, art.height)
      // The CAD anchor already uses the coordinates after changing the garment dimensions.
      const placementMode = art.placement === 'cad' ? -1 : Number(art.wrap)
      uniforms.printTransform.value[layerIndex].set(Math.cos(angle), Math.sin(angle), art.part, placementMode)
      uniforms.printRect.value[layerIndex].copy(slots[slot].rect)
      const mark = art.mark?.tool
      uniforms.wearLayer.value[layerIndex] = mark?.kind === "distress" ? (mark.preset === "fade" ? .75 : mark.preset === "rough" ? 1 : .9) : 0
    })
  }

  return {
    attach, update,
    setDimensions({ lengthMm, widthMm, sleeveMm }) {
      uniforms.bodyLengthMm.value = lengthMm
      uniforms.bodyWidthMm.value = widthMm
      uniforms.sleeveLengthMm.value = sleeveMm
    },
    setSleeveProjection(projection) {
      k52SleeveProjectionOrder.forEach((name, index) => {
        const part = projection?.[name]
        const bicep = part?.bicep
        uniforms.sleeveCap.value[index].set(part?.capUnderarmMm ?? 0, part?.capDepthMm ?? 1,
          part?.capHeightFactor ?? 0, part?.capShiftMm ?? 0)
        uniforms.sleeveLengthRange.value[index].set(part?.lengthStartMm ?? k52SleeveFit.patternStartMm,
          part?.lengthEndMm ?? k52SleeveFit.patternEndMm)
        uniforms.sleeveBicep.value[index].set(bicep?.centerMm ?? 0, bicep?.startMm ?? 0,
          bicep?.stationMm ?? 1, bicep?.endMm ?? 2)
        uniforms.sleeveBicepFactor.value.setComponent(index, bicep?.factor ?? 0)
      })
    },
    dispose: () => texture.dispose(),
  }
}

export async function createPreview(canvas, seams, signal, onView) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: !matchMedia('(pointer: coarse)').matches, powerPreference: 'high-performance' })
  const ink = createArtworkPass(seams)
  let fitting
  try {
    fitting = await loadFitting(renderer.capabilities.getMaxAnisotropy(), { signal, attachArtwork: ink.attach })
    signal.throwIfAborted()
  } catch (error) {
    if (fitting) {
      fitting.disposeRelief()
      disposeFitting(fitting.body)
    }
    ink.dispose()
    renderer.dispose()
    throw error
  }

  const { body, inspectSleeve } = fitting
  const camera = new T.PerspectiveCamera(26, 1, .05, 12)
  const scene = new T.Scene()
  const subject = new T.Group()
  subject.add(body)
  scene.add(subject, new T.HemisphereLight(0xfffbef, 0xcbced4, 1.34))
  for (const [color, power, x, y, z] of [
    [0xfff4e3, 3.65, -4, 4, 2.4], [0xf4f7ff, 1.07, 3, 1.5, 2],
    [0xf4f7ff, 3.35, 2, 2, -2], [0xfff7e9, 2.45, -2, 2, -1.1],
  ]) {
    const light = new T.DirectionalLight(color, power)
    light.position.set(x, y, z)
    scene.add(light)
  }

  const dock = canvas.closest("[data-main-dock]")
  const dockMoving = () => dock && (dock.dataset.dividerDragging || dock.dataset.dockAnimating)
  const previewArea = canvas.parentElement
  const framingHeight = 1.285 + k52Axes.lengthMm.limit * .001
  const framingWidth = .85 + k52Axes.widthMm.limit * .001
  const projectionScale = (w,h) => Math.min(h/framingHeight,w/framingWidth)
  let renderedWidth=0,renderedHeight=0,renderedRatio=0
  // The framebuffer remains unchanged during dock motion, but its composition
  // has the exact optical scale of the destination viewport. Camera orientation
  // and perspective are invariant across viewport aspect changes.
  function freezeFrame(){
    if(!previewArea||!renderedWidth||!renderedHeight)return
    const w=previewArea.clientWidth,h=previewArea.clientHeight
    if(!w||!h)return
    const scale=projectionScale(w,h)/projectionScale(renderedWidth,renderedHeight)
    canvas.style.setProperty("--k52-frame-width",renderedWidth+"px")
    canvas.style.setProperty("--k52-frame-height",renderedHeight+"px")
    canvas.style.setProperty("--k52-frame-scale",String(scale))
    canvas.dataset.frozenFrame="true"
  }
  function thawFrame(){
    if(!canvas.dataset.frozenFrame)return
    delete canvas.dataset.frozenFrame
    for(const key of ["--k52-frame-width","--k52-frame-height","--k52-frame-scale"])canvas.style.removeProperty(key)
  }
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let layers = [], renderedLayers, frame = 0, last = 0, sizeChanged = true
  const pointers = new Map()
  let current = { ...views[1], pitch: 0 }, viewIndex = -1
  let goal = { ...current },regionPart=null
  let spinYaw=0,spinPitch=0,spinSample=null
  function stopSpin(){
    spinYaw=spinPitch=0;spinSample=null;delete canvas.dataset.k52Spin
  }
  let active = true
  let dimensions = baseK52Dimensions, renderedDimensions = baseK52Dimensions
  const axes = ['x', 'y', 'zoom', 'pitch']
  const request = () => {
    if (active && !frame && !document.hidden && canvas.clientWidth && canvas.clientHeight) {
      frame = requestAnimationFrame(draw)
    }
  }
  function draw(now) {
    frame = 0
    if (dockMoving()) { if(spinYaw||spinPitch){stopSpin();goal={...current}} freezeFrame(); return }
    const {clientWidth:w,clientHeight:h}=dock&&previewArea?previewArea:canvas
    if(!w||!h)return
    const staticRatio=Math.min(2,devicePixelRatio||1,Math.sqrt(1100000/(w*h)))
    // During camera motion trade only temporary pixel density for frame time.
    // The full-resolution buffer is restored exactly once when motion settles.
    const cameraMoving=Boolean(pointers.size||spinYaw||spinPitch||
      Math.abs(Math.atan2(Math.sin(goal.angle-current.angle),Math.cos(goal.angle-current.angle)))>.001||
      axes.some(key=>Math.abs(goal[key]-current[key])>.001))
    const ratio=cameraMoving?Math.min(staticRatio,1,Math.sqrt(300000/(w*h))):staticRatio
    if(cameraMoving!==Boolean(canvas.dataset.cameraMoving)){if(cameraMoving)canvas.dataset.cameraMoving="true";else delete canvas.dataset.cameraMoving}
    if(Math.abs(ratio-renderedRatio)>.01){
      renderer.setPixelRatio(ratio);renderedRatio=ratio
    }
    if(sizeChanged||w!==renderedWidth||h!==renderedHeight){
      camera.aspect=w/h;camera.updateProjectionMatrix();renderedWidth=w;renderedHeight=h
      renderer.setSize(w,h,false);sizeChanged=false
    }
    const dt=clamp(now-last,2,120)
    const spinning=!motion.matches&&!pointers.size&&(Math.abs(spinYaw)>.00008||Math.abs(spinPitch)>.00008)
    if(spinning){
      const yaw=decayStep(spinYaw,dt,205),pitch=decayStep(spinPitch,dt,175)
      goal.angle+=yaw.delta;goal.pitch=clamp(goal.pitch+pitch.delta,-.38,.38)
      spinYaw=yaw.velocity;spinPitch=pitch.velocity
      if(goal.pitch===-.38||goal.pitch===.38)spinPitch=0
      if(Math.abs(spinYaw)<.00008&&Math.abs(spinPitch)<.00008)stopSpin()
    }else if(spinYaw||spinPitch)stopSpin()
    const turn = Math.atan2(Math.sin(goal.angle - current.angle), Math.cos(goal.angle - current.angle))
    const step = motion.matches || pointers.size || spinning ? 1 : 1 - Math.exp(-13 * dt / 1000)
    last = now
    current.angle += turn * step
    for (const key of axes) current[key] += (goal[key] - current[key]) * step
    if(regionPart!==null)canvas.dataset.k52Region=String(regionPart);else delete canvas.dataset.k52Region
    const zoomLabel=current.zoom.toFixed(3)
    if(canvas.dataset.k52Zoom!==zoomLabel)canvas.dataset.k52Zoom=zoomLabel
    subject.rotation.set(current.pitch, current.angle, 0, 'XYZ')
    const index = ((Math.round(current.angle * 2 / Math.PI) % 4) + 4) % 4
    if (index !== viewIndex) { viewIndex = index; onView?.([1, 3, 0, 4][index]) }
    // Keep the camera fixed across fit changes, including at the largest supported size.
    const height = Math.max(framingHeight, framingWidth / camera.aspect)
    // Keep dolly zoom behavior but make aspect fitting optical. This makes the
    // old frame's uniform compositor transform identical to the new projection.
    const opticalZoom=dock ? framingHeight/height : 1
    if(camera.zoom!==opticalZoom){camera.zoom=opticalZoom;camera.updateProjectionMatrix()}
    camera.position.set(current.x, current.y, (dock?framingHeight:height) / current.zoom / (2 * Math.tan(camera.fov * Math.PI / 360)))
    camera.lookAt(current.x, current.y, 0)
    if (renderedLayers !== layers || !sameK52Dimensions(renderedDimensions, dimensions)) {
      fitting.setStuds(layers,dimensions)
    }
    if (renderedLayers !== layers) {
      ink.update(layers.filter(art => art.mark?.tool.kind !== 'rivets'))
      renderedLayers = layers
    }
    if (!sameK52Dimensions(renderedDimensions, dimensions)) {
      ink.setDimensions(dimensions)
      if (dimensions.lengthMm !== renderedDimensions.lengthMm || dimensions.widthMm !== renderedDimensions.widthMm) {
        fitting.setDimensions(dimensions)
      }
      renderedDimensions = dimensions
    }
    const fadingRelief=fitting.updateRelief(now,motion.matches)
    renderer.render(scene, camera)
    thawFrame()
    fitting.startRelief(request)
    if (fadingRelief || spinYaw || spinPitch || Math.abs(turn) > .0005 || axes.some(key => Math.abs(goal[key] - current[key]) > .0005)) request()
    else if(!pointers.size&&Math.abs(renderedRatio-staticRatio)>.01)request()
  }
  function fitRegion(part){
    const angle=part===1||part===2?0:views[part].angle
    const box=fitting.regionBounds(part,angle,dimensions)
    if(box.isEmpty())return {...views[part],pitch:0}
    const area=dock&&previewArea?previewArea:canvas,aspect=Math.max(.15,area.clientWidth/Math.max(1,area.clientHeight))
    const height=Math.max(framingHeight,framingWidth/aspect),optical=dock?framingHeight/height:1
    const tan=Math.tan(camera.fov*Math.PI/360)
    const size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3())
    const distance=box.max.z+Math.max(size.y*.5*optical/(tan*.85),size.x*.5*optical/(tan*aspect*.88))
    const zoom=clamp((dock?framingHeight:height)/(2*tan*Math.max(.1,distance)),.8,2.4)
    return {angle,x:center.x,y:center.y,zoom,pitch:0}
  }
  function measure() {
    sizeChanged = true
    if(regionPart!==null&&!dockMoving())goal=fitRegion(regionPart)
    if (dockMoving()) freezeFrame()
    else request()
  }
  dock?.addEventListener("k52-dock-settled", measure)
  const observer = new ResizeObserver(measure)
  observer.observe(dock&&previewArea?previewArea:canvas)
  const listening = new AbortController()
  const options = { signal: listening.signal }
  function zoom(factor) {
    regionPart=null;goal.zoom = clamp(goal.zoom * factor, .8, 2.65)
    request()
  }
  // A new primary touch always starts a fresh rotation. Safari may omit
  // a pointerup/cancel during app switches or an interrupted multi-touch.
  let touchCount=0,lastTouchAt=-Infinity,pinch=null
  function clearGesture(){
    pointers.clear();pinch=null;delete canvas.dataset.k52Gesture;stopSpin();request()
  }
  function pinchDistance(){
    const pair=Array.from(pointers.values())
    if(pair.length!==2||pair.some(p=>p.type!=="touch"))return 0
    return Math.hypot(pair[0].x-pair[1].x,pair[0].y-pair[1].y)
  }
  const trackTouches=event=>{
    touchCount=event.targetTouches.length
    lastTouchAt=performance.now()
    if(touchCount!==2)pinch=null
    if(!touchCount&&pointers.size){
      // Give pointerup the opportunity to finish normal inertia first.
      setTimeout(()=>{if(!touchCount&&pointers.size&&Array.from(pointers.values()).some(p=>p.type==="touch"))clearGesture()},0)
    }
  }
  for(const name of ["touchstart","touchmove","touchend","touchcancel"])
    canvas.addEventListener(name,trackTouches,{...options,passive:true})
  for(const name of ["gesturestart","gesturechange"])
    canvas.addEventListener(name,event=>event.preventDefault(),{...options,passive:false})
  canvas.addEventListener('pointerdown', event => {
    if(event.button!==0)return
    if(event.pointerType==="touch"){
      lastTouchAt=performance.now()
      if(event.isPrimary){pointers.clear();pinch=null}
    }else if(pointers.size)return
    if(pointers.size>=2)return
    try{canvas.setPointerCapture(event.pointerId)}catch{}
    if(!pointers.size){regionPart=null;stopSpin();goal={...current};spinSample=motionSample(event.clientX,event.clientY,event.timeStamp);canvas.dataset.k52Gesture="rotate"}
    else stopSpin()
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY,type:event.pointerType})
    if(pointers.size===2){
      const distance=pinchDistance()
      if(distance>=24)pinch={distance,zoom:goal.zoom}
    }
    request()
  },options)
  canvas.addEventListener('pointermove',event=>{
    const prior=pointers.get(event.pointerId)
    if(!prior)return
    if(event.pointerType==="touch"){
      lastTouchAt=performance.now()
      // The DOM touch list is authoritative, not a possibly stale pointer map.
      if(touchCount<2&&pointers.size>1){
        for(const id of pointers.keys())if(id!==event.pointerId)pointers.delete(id)
        pinch=null;stopSpin()
      }
    }
    const point={x:event.clientX,y:event.clientY,type:prior.type}
    pointers.set(event.pointerId,point)
    if(touchCount===2&&pointers.size===2&&event.pointerType==="touch"){
      stopSpin()
      const distance=pinchDistance()
      if(distance<24)return
      if(!pinch){pinch={distance,zoom:goal.zoom};return}
      if(Math.abs(distance-pinch.distance)<4&&canvas.dataset.k52Gesture!=="pinch")return
      canvas.dataset.k52Gesture="pinch"
      goal.zoom=clamp(pinch.zoom*distance/pinch.distance,.8,2.65)
      request();return
    }
    canvas.dataset.k52Gesture="rotate"
    pinch=null
    if(!spinSample)spinSample=motionSample(prior.x,prior.y,event.timeStamp-16)
    updateMotion(spinSample,point.x,point.y,event.timeStamp)
    goal.angle+=(point.x-prior.x)*.012
    goal.pitch=clamp(goal.pitch+(point.y-prior.y)*.005,-.38,.38)
    request()
  },options)
  function finishPointer(event,name){
    if(!pointers.delete(event.pointerId))return
    pinch=null
    if(event.pointerType==="touch")lastTouchAt=performance.now()
    if(!pointers.size)delete canvas.dataset.k52Gesture
    if(name!=="pointerup"||pointers.size||!spinSample||motion.matches){stopSpin();request();return}
    spinYaw=clamp(releaseVelocity(spinSample,"x",event.timeStamp)*.012,-.014,.014)
    spinPitch=clamp(releaseVelocity(spinSample,"y",event.timeStamp)*.005,-.004,.004)
    spinSample=null
    if(Math.abs(spinYaw)>.00035||Math.abs(spinPitch)>.00035){canvas.dataset.k52Spin="true";request()}
    else {stopSpin();request()}
  }
  for(const name of ["pointerup","pointercancel","lostpointercapture"]){
    canvas.addEventListener(name,event=>finishPointer(event,name),options)
    if(name!=="lostpointercapture")window.addEventListener(name,event=>{
      if(event.target!==canvas&&pointers.has(event.pointerId))finishPointer(event,name)
    },{...options,capture:true})
  }
  window.addEventListener("blur",()=>{touchCount=0;clearGesture()},options)
  canvas.addEventListener('wheel',event=>{
    event.preventDefault()
    if(pointers.size||performance.now()-lastTouchAt<500||event.sourceCapabilities?.firesTouchEvents)return
    stopSpin();zoom(Math.exp(-event.deltaY*.002))
  },{...options,passive:false})
  canvas.addEventListener('webglcontextrestored', request, options)
  document.addEventListener('visibilitychange',()=>{if(document.hidden){touchCount=0;clearGesture()}else request()},options)
  measure()
  return {
    update(value) { layers = value; request() },
    setFabric(value) { fitting.setFabric(value); request() },
    setSleeveProjection(value) { ink.setSleeveProjection(value); request() },
    setDimensions(value) {
      for (const axis of Object.keys(k52Axes)) if (!Number.isFinite(value[axis])) return
      dimensions = {
        lengthMm: clamp(value.lengthMm, -k52Axes.lengthMm.limit, k52Axes.lengthMm.limit),
        widthMm: clamp(value.widthMm, -k52Axes.widthMm.limit, k52Axes.widthMm.limit),
        sleeveMm: clamp(value.sleeveMm, -k52Axes.sleeveMm.limit, k52Axes.sleeveMm.limit),
      }
      if(regionPart!==null)goal=fitRegion(regionPart)
      request()
    },
    setZipper(value) { fitting.setZipper(value); request() },
    stopCamera() { regionPart=null;stopSpin();goal = { ...current };request() },
    focus(part) {
      regionPart=null;stopSpin();inspectSleeve(null)
      goal = { ...views[part], pitch: 0 }
      request()
    },
    focusRegion(part) {
      regionPart=part;stopSpin();inspectSleeve(null);goal=fitRegion(part);request()
    },
    focusSeam(side, reveal) {
      regionPart=null;stopSpin();inspectSleeve(reveal ? side : null)
      goal = { angle: side === 1 ? 1.65 : -1.65, x: 0, y: -.22, zoom: 1.40, pitch: 0 }
      request()
    },
    revealSeam(side) { inspectSleeve(side); request() },
    turn(amount) {
      regionPart=null;stopSpin();goal.angle += amount
      request()
    },
    zoom,
    measure,
    dispose() {
      active = false
      stopSpin();delete canvas.dataset.cameraMoving;cancelAnimationFrame(frame)
      observer.disconnect()
      thawFrame()
      dock?.removeEventListener("k52-dock-settled", measure)
      listening.abort()
      fitting.disposeRelief()
      disposeFitting(body)
      ink.dispose()
      renderer.dispose()
    },
  }
}

function disposeFitting(body) {
  const materials = new Set()
  body.traverse(mesh => {
    if (!mesh.isMesh) return
    if(mesh.isInstancedMesh)mesh.dispose()
    mesh.geometry.dispose()
    if (Array.isArray(mesh.material)) mesh.material.forEach(material => materials.add(material))
    else materials.add(mesh.material)
  })
  const normalMaps = new Set([...materials].map(material => material.normalMap).filter(Boolean))
  for (const texture of normalMaps) texture.dispose()
  for (const material of materials) material.dispose()
}
