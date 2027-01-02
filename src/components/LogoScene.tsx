import { useEffect, useRef, useState } from 'react'
import type { Group, Material, Mesh, Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { useTheme } from '../lib/theme'
import { cn } from '../lib/utils'

type Theme = 'light' | 'dark'

function createPageShape(THREE: typeof import('three'), side: 1 | -1) {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0.42)
  shape.bezierCurveTo(side * 0.55, 0.58, side * 1.28, 0.62, side * 2.02, 0.7)
  shape.lineTo(side * 1.96, -0.28)
  shape.bezierCurveTo(side * 1.25, -0.44, side * 0.52, -0.38, 0, -0.18)
  shape.closePath()
  return shape
}

export function LogoScene({ className }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const { theme } = useTheme()
  const themeRef = useRef<Theme>(theme)
  const themeUpdater = useRef<((next: Theme) => void) | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    themeRef.current = theme
    themeUpdater.current?.(theme)
  }, [theme])

  useEffect(() => {
    let cancelled = false
    let disposed = false
    let frame = 0
    let renderer: WebGLRenderer | undefined
    let scene: Scene | undefined
    let camera: PerspectiveCamera | undefined
    let group: Group | undefined
    let observer: IntersectionObserver | undefined
    let resizeObserver: ResizeObserver | undefined
    let visible = true
    const cleanups: (() => void)[] = []

    setReady(false)
    setFailed(false)

    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    const canRender3d = window.matchMedia('(min-width: 1024px)').matches &&
      window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !connection?.saveData && !/^(slow-)?2g$/.test(connection?.effectiveType ?? '')
    if (!canRender3d) return

    const start = async () => {
      const THREE = await import('three')
      if (cancelled || disposed || !host.current) return
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' })
      } catch {
        setFailed(true)
        return
      }

      const container = host.current
      const dark = themeRef.current === 'dark'
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
      renderer.setClearColor(0x000000, 0)
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.domElement.className = 'h-full w-full'
      renderer.domElement.setAttribute('aria-hidden', 'true')
      container.appendChild(renderer.domElement)

      scene = new THREE.Scene()
      camera = new THREE.PerspectiveCamera(35, 1, 0.1, 40)
      camera.position.set(0, 0.08, 9.4)
      camera.lookAt(0, 0.08, 0)

      const ambient = new THREE.AmbientLight(0xffffff, dark ? 1.7 : 2.3)
      scene.add(ambient)
      const key = new THREE.DirectionalLight(0xffffff, dark ? 2.2 : 3.1)
      key.position.set(4.5, 5.5, 7)
      scene.add(key)
      const rim = new THREE.PointLight(dark ? 0xF6C15A : 0xE0B45A, dark ? 12 : 7, 30)
      rim.position.set(-3.6, 2.4, 5)
      scene.add(rim)

      group = new THREE.Group()
      group.position.y = 0.08
      group.rotation.x = -0.06
      group.rotation.y = 0.12
      scene.add(group)

      const glowCanvas = document.createElement('canvas')
      glowCanvas.width = 256
      glowCanvas.height = 256
      const glowContext = glowCanvas.getContext('2d')
      if (glowContext) {
        const gradient = glowContext.createRadialGradient(128, 128, 10, 128, 128, 128)
        gradient.addColorStop(0, 'rgba(255, 255, 255, 0.46)')
        gradient.addColorStop(0.48, 'rgba(255, 255, 255, 0.13)')
        gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')
        glowContext.fillStyle = gradient
        glowContext.fillRect(0, 0, 256, 256)
      }
      const glowMaterial = new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(glowCanvas),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        color: dark ? 0x2FA874 : 0x9CCFB6,
        opacity: dark ? 0.66 : 0.4
      })
      const glow = new THREE.Sprite(glowMaterial)
      glow.scale.set(6.8, 6.8, 1)
      glow.position.set(0, 0.55, -1.2)
      group.add(glow)

      const book = new THREE.Group()
      book.position.set(0, -1.04, 0)
      group.add(book)

      const pageMaterial = new THREE.MeshStandardMaterial({
        color: dark ? 0xEFE8D9 : 0xFFFDF8,
        roughness: 0.62,
        metalness: 0.05
      })
      const coverMaterial = new THREE.MeshStandardMaterial({
        color: dark ? 0x0E5A45 : 0x0B4A38,
        roughness: 0.38,
        metalness: 0.46
      })
      const edgeMaterial = new THREE.MeshStandardMaterial({
        color: dark ? 0xF6C15A : 0xD9A43A,
        roughness: 0.28,
        metalness: 0.74
      })
      const goldMaterial = new THREE.MeshStandardMaterial({
        color: dark ? 0xFFD25A : 0xF2B632,
        emissive: dark ? 0xf2a93b : 0x3a2400,
        emissiveIntensity: dark ? 1.15 : 0.08,
        roughness: 0.24,
        metalness: 0.42
      })
      const emeraldMaterial = new THREE.MeshStandardMaterial({
        color: dark ? 0x3FD39A : 0x00945E,
        emissive: dark ? 0x19a974 : 0x03180f,
        emissiveIntensity: dark ? 1 : 0.05,
        roughness: 0.28,
        metalness: 0.28
      })
      const stemGoldMaterial = new THREE.MeshBasicMaterial({ color: dark ? 0xF6C45C : 0xC89A2C, transparent: true, opacity: dark ? 0.8 : 0.72 })
      const stemEmeraldMaterial = new THREE.MeshBasicMaterial({ color: dark ? 0x4CCDA0 : 0x007A4E, transparent: true, opacity: dark ? 0.8 : 0.72 })
      const lineMaterial = new THREE.LineBasicMaterial({ color: dark ? 0xf3c469 : 0xc1913a, transparent: true, opacity: dark ? 0.32 : 0.22 })

      for (const side of [-1, 1] as const) {
        const pageGeometry = new THREE.ExtrudeGeometry(createPageShape(THREE, side), {
          depth: 0.1,
          bevelEnabled: true,
          bevelSegments: 2,
          bevelSize: 0.018,
          bevelThickness: 0.018,
          curveSegments: 16
        })
        const page = new THREE.Mesh(pageGeometry, [pageMaterial, edgeMaterial])
        page.position.z = 0.02
        book.add(page)

        const coverGeometry = new THREE.ExtrudeGeometry(createPageShape(THREE, side), {
          depth: 0.17,
          bevelEnabled: true,
          bevelSegments: 2,
          bevelSize: 0.026,
          bevelThickness: 0.026,
          curveSegments: 16
        })
        const cover = new THREE.Mesh(coverGeometry, [coverMaterial, edgeMaterial])
        cover.position.set(side * 0.025, -0.055, -0.085)
        cover.scale.set(1.055, 1.075, 1)
        book.add(cover)
      }

      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.78, 0.24), goldMaterial)
      spine.position.set(0, -0.03, 0.075)
      spine.rotation.z = 0
      book.add(spine)

      const nodeDefs: { p: [number, number, number]; r: number; kind: 'gold' | 'emerald'; hub?: boolean }[] = [
        { p: [0, 0.78, 0.18], r: 0.27, kind: 'gold', hub: true },
        { p: [-1.28, 0.72, 0.05], r: 0.11, kind: 'gold' },
        { p: [1.32, 0.78, 0.05], r: 0.11, kind: 'gold' },
        { p: [-0.56, 1.52, 0.1], r: 0.1, kind: 'gold' },
        { p: [0.18, 1.92, 0.04], r: 0.13, kind: 'gold' },
        { p: [0.86, 1.48, 0.06], r: 0.1, kind: 'gold' },
        { p: [-0.78, 0.2, 0.12], r: 0.085, kind: 'gold' },
        { p: [0.82, 0.24, 0.12], r: 0.085, kind: 'gold' },
        { p: [-1.62, 0.24, 0], r: 0.06, kind: 'gold' },
        { p: [1.65, 0.28, 0], r: 0.06, kind: 'gold' },
        { p: [-0.88, 1.04, 0.16], r: 0.09, kind: 'emerald' },
        { p: [0.96, 1.08, 0.14], r: 0.09, kind: 'emerald' },
        { p: [-0.44, 0.13, 0.18], r: 0.07, kind: 'emerald' },
        { p: [0.38, 0.02, 0.18], r: 0.06, kind: 'emerald' },
        { p: [-1.54, 0.96, 0], r: 0.06, kind: 'emerald' },
        { p: [1.58, 1.0, 0], r: 0.06, kind: 'emerald' }
      ]

      const sphereGeometry = new THREE.SphereGeometry(1, 20, 16)
      const nodes: { mesh: Mesh; base: number; hub?: boolean; phase: number }[] = []
      for (const [index, node] of nodeDefs.entries()) {
        const mesh = new THREE.Mesh(sphereGeometry, node.kind === 'gold' ? goldMaterial : emeraldMaterial)
        mesh.position.set(...node.p)
        mesh.scale.setScalar(node.r)
        group.add(mesh)
        if (!node.hub) nodes.push({ mesh, base: node.r, hub: node.hub, phase: index * 0.7 })
        else nodes.push({ mesh, base: node.r, hub: true, phase: 0 })
      }

      const basePoint = new THREE.Vector3(0, -0.42, 0.06)
      const stemTargets = nodeDefs.filter((node) => !node.hub && Math.hypot(node.p[0], node.p[1] - 0.4) > 0.55)
      for (const node of stemTargets) {
        const target = new THREE.Vector3(...node.p)
        const side = Math.sign(target.x) || 1
        const curve = new THREE.CatmullRomCurve3([
          basePoint.clone(),
          new THREE.Vector3(side * 0.18, -0.12, 0.08),
          new THREE.Vector3(target.x * 0.48, target.y * 0.52, target.z + 0.03),
          target
        ])
        const stem = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 20, 0.014, 5, false),
          node.kind === 'gold' ? stemGoldMaterial : stemEmeraldMaterial
        )
        group.add(stem)
      }

      const edges: number[] = []
      const connect = (a: number, b: number) => {
        const from = nodeDefs[a].p
        const to = nodeDefs[b].p
        edges.push(from[0], from[1], from[2], to[0], to[1], to[2])
      }
      for (const index of [1, 2, 3, 4, 5, 6, 7, 10, 11]) connect(0, index)
      connect(1, 3)
      connect(2, 5)
      connect(3, 4)
      connect(4, 5)
      connect(1, 6)
      connect(2, 7)
      connect(6, 12)
      connect(7, 13)
      connect(1, 10)
      connect(2, 11)
      connect(3, 14)
      connect(5, 15)
      const edgeGeometry = new THREE.BufferGeometry()
      edgeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(edges, 3))
      group.add(new THREE.LineSegments(edgeGeometry, lineMaterial))

      const pointer = { x: 0, y: 0 }
      const current = { x: 0, y: 0 }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const onPointerMove = (event: PointerEvent) => {
        const rect = container.getBoundingClientRect()
        pointer.x = ((event.clientX - rect.left) / rect.width - 0.5) * 2
        pointer.y = ((event.clientY - rect.top) / rect.height - 0.5) * 2
      }
      const onPointerLeave = () => { pointer.x = 0; pointer.y = 0 }
      if (!reduced) {
        container.addEventListener('pointermove', onPointerMove)
        container.addEventListener('pointerleave', onPointerLeave)
        cleanups.push(() => {
          container.removeEventListener('pointermove', onPointerMove)
          container.removeEventListener('pointerleave', onPointerLeave)
        })
      }

      const applyTheme = (next: Theme) => {
        const isDark = next === 'dark'
        pageMaterial.color.set(isDark ? 0xEFE8D9 : 0xFFFDF8)
        coverMaterial.color.set(isDark ? 0x0E5A45 : 0x0B4A38)
        edgeMaterial.color.set(isDark ? 0xF6C15A : 0xD9A43A)
        goldMaterial.color.set(isDark ? 0xFFD25A : 0xF2B632)
        goldMaterial.emissive.set(isDark ? 0xf2a93b : 0x3a2400)
        goldMaterial.emissiveIntensity = isDark ? 1.15 : 0.08
        emeraldMaterial.color.set(isDark ? 0x3FD39A : 0x00945E)
        emeraldMaterial.emissive.set(isDark ? 0x19a974 : 0x03180f)
        emeraldMaterial.emissiveIntensity = isDark ? 1 : 0.05
        stemGoldMaterial.color.set(isDark ? 0xF6C45C : 0xC89A2C)
        stemEmeraldMaterial.color.set(isDark ? 0x4CCDA0 : 0x007A4E)
        lineMaterial.color.set(isDark ? 0xf3c469 : 0xc1913a)
        lineMaterial.opacity = isDark ? 0.32 : 0.22
        glowMaterial.color.set(isDark ? 0x2FA874 : 0x9CCFB6)
        glowMaterial.opacity = isDark ? 0.66 : 0.4
        ambient.intensity = isDark ? 1.7 : 2.3
        key.intensity = isDark ? 2.2 : 3.1
        rim.color.set(isDark ? 0xF6C15A : 0xE0B45A)
        rim.intensity = isDark ? 12 : 7
      }
      themeUpdater.current = applyTheme
      applyTheme(themeRef.current)

      const resize = () => {
        if (!renderer || !camera) return
        const { clientWidth, clientHeight } = container
        if (!clientWidth || !clientHeight) return
        renderer.setSize(clientWidth, clientHeight, false)
        camera.aspect = clientWidth / clientHeight
        camera.updateProjectionMatrix()
      }
      resizeObserver = new ResizeObserver(resize)
      resizeObserver.observe(container)
      resize()

      const clock = new THREE.Clock()
      const render = () => {
        frame = requestAnimationFrame(render)
        if (!visible || document.hidden || !renderer || !scene || !camera || !group) return
        const elapsed = clock.getElapsedTime()
        if (!reduced) {
          const intro = Math.min(1, elapsed / 1.35)
          const ease = 1 - Math.pow(1 - intro, 3)
          current.x += (pointer.x - current.x) * 0.045
          current.y += (pointer.y - current.y) * 0.045
          group.scale.setScalar(0.86 + 0.14 * ease)
          group.rotation.y = 0.12 + current.x * 0.24 + Math.sin(elapsed * 0.28) * 0.08 - 0.2 * (1 - ease)
          group.rotation.x = -0.06 + current.y * 0.1 + Math.sin(elapsed * 0.4) * 0.025 - 0.08 * (1 - ease)
          group.position.y = 0.08 - 0.16 * (1 - ease) + Math.sin(elapsed * 0.82) * 0.055
          for (const node of nodes) {
            const appear = Math.min(1, Math.max(0, (elapsed - node.phase * 0.055) / 0.55))
            const appearEase = 1 - Math.pow(1 - appear, 3)
            const pulse = 1 + Math.sin(elapsed * (node.hub ? 1.5 : 1.1) + node.phase) * (node.hub ? 0.06 : 0.09)
            node.mesh.scale.setScalar(node.base * appearEase * pulse)
          }
        }
        renderer.render(scene, camera)
      }

      observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting }, { threshold: 0.05 })
      observer.observe(container)
      setReady(true)
      if (reduced) renderer.render(scene, camera)
      else render()
    }

    const scheduleIdle = (cb: () => void) => typeof window.requestIdleCallback === 'function'
      ? window.requestIdleCallback(cb, { timeout: 1500 })
      : window.setTimeout(cb, 150)
    const idleId = scheduleIdle(() => { void start().catch(() => { if (!cancelled) setFailed(true) }) })

    return () => {
      cancelled = true
      if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId as number)
      else window.clearTimeout(idleId as number)
      disposed = true
      cancelAnimationFrame(frame)
      observer?.disconnect()
      resizeObserver?.disconnect()
      cleanups.forEach((cleanup) => cleanup())
      themeUpdater.current = null
      scene?.traverse((object: Object3D) => {
        const mesh = object as Mesh
        if (mesh.geometry) mesh.geometry.dispose()
        const material = mesh.material as Material | Material[] | undefined
        const materials = Array.isArray(material) ? material : material ? [material] : []
        for (const item of materials) {
          const texture = (item as Material & { map?: { dispose: () => void } }).map
          texture?.dispose()
          item.dispose()
        }
      })
      renderer?.dispose()
      renderer?.domElement.remove()
    }
  }, [])

  return (
    <div className={cn('relative isolate mx-auto h-[220px] w-full max-w-[560px] sm:h-[380px] lg:h-[480px]', className)}>
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      {(failed || !ready) && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div aria-hidden="true" className="absolute h-[58%] w-[58%] rounded-full bg-brand-500/15 blur-3xl" />
          <img src="/logo-mark.webp" alt="" width={256} height={256} decoding="async" className="relative w-[46%] max-w-xs rounded-[28%] bg-surface p-4 shadow-2xl" />
        </div>
      )}
    </div>
  )
}
