import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { buildIsland } from './voxels.js';

const box = new THREE.BoxGeometry(1, 1, 1);
const obj = new THREE.Object3D();
const col = new THREE.Color();

function Voxels({ list, glow }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    list.forEach(([x, y, z, c, s], i) => { obj.position.set(x, y, z); if (Array.isArray(s)) obj.scale.set(...s); else obj.scale.setScalar(s * 0.998); obj.updateMatrix(); ref.current.setMatrixAt(i, obj.matrix); ref.current.setColorAt(i, col.set(c)); });
    ref.current.instanceMatrix.needsUpdate = true; ref.current.instanceColor.needsUpdate = true;
  }, [list]);
  return <instancedMesh ref={ref} args={[box, undefined, list.length]} castShadow={!glow} receiveShadow={!glow}>{glow ? <meshBasicMaterial toneMapped={false} /> : <meshStandardMaterial roughness={0.62} metalness={0.06} />}</instancedMesh>;
}
function Leds({ list }) {
  const ref = useRef(null), last = useRef(0);
  useLayoutEffect(() => { list.forEach(([x, y, z], i) => { obj.position.set(x, y, z); obj.scale.set(0.17, 0.17, 0.06); obj.updateMatrix(); ref.current.setMatrixAt(i, obj.matrix); ref.current.setColorAt(i, col.set('#1cdffd')); }); }, [list]);
  useFrame(({ clock }) => {
    if (clock.elapsedTime - last.current < 0.22) return;
    last.current = clock.elapsedTime;
    list.forEach((l, i) => ref.current.setColorAt(i, col.set(Math.sin(clock.elapsedTime * (1 + l[3] * 3) + l[3] * 40) > -0.2 ? (l[3] > 0.86 ? '#ffc933' : '#4fe9ff') : '#1c4f86')));
    ref.current.instanceColor.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[box, undefined, list.length]}><meshBasicMaterial toneMapped={false} /></instancedMesh>;
}

const Part = ({ p, s, c }) => <mesh position={p} scale={s} geometry={box} castShadow><meshStandardMaterial color={c} roughness={0.7} /></mesh>;
/** Pekerja voxel. job: miner | farmer | builder */
function Worker({ position, rotation, job, shirt, trousers, hat }) {
  const arm = useRef(null), body = useRef(null), prop = useRef(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (job === 'miner') { arm.current.rotation.x = -1.5 + Math.max(0, Math.sin(t * 4.2)) * 1.25; body.current.rotation.x = 0.05 + Math.max(0, Math.sin(t * 4.2 - 0.5)) * 0.1; }
    if (job === 'farmer') { arm.current.rotation.x = -0.9 + Math.sin(t * 2.2) * 0.35; body.current.rotation.y = Math.sin(t * 0.7) * 0.3; }
    if (job === 'builder') { const k = (Math.sin(t * 1.5) + 1) / 2; arm.current.rotation.x = -0.6 - k * 1.4; prop.current.visible = k < 0.96; }
  });
  return (
    <group position={position} rotation={[0, rotation, 0]} scale={0.92}><group ref={body}>
      <Part p={[-0.17, 0.35, 0]} s={[0.3, 0.7, 0.32]} c={trousers} /><Part p={[0.17, 0.35, 0]} s={[0.3, 0.7, 0.32]} c={trousers} /><Part p={[0, 1.05, 0]} s={[0.7, 0.75, 0.38]} c={shirt} />
      <Part p={[0, 1.72, 0]} s={[0.58, 0.58, 0.56]} c="#e0ac86" /><Part p={[-0.13, 1.74, 0.285]} s={[0.09, 0.12, 0.02]} c="#0b1b33" /><Part p={[0.13, 1.74, 0.285]} s={[0.09, 0.12, 0.02]} c="#0b1b33" /><Part p={[0, 2.04, 0]} s={job === 'farmer' ? [1, 0.12, 1] : [0.66, 0.2, 0.64]} c={hat} />{job === 'farmer' && <Part p={[0, 2.16, 0]} s={[0.6, 0.2, 0.6]} c={hat} />}{job === 'miner' && <mesh position={[0, 2.04, 0.34]} scale={[0.18, 0.14, 0.06]} geometry={box}><meshBasicMaterial color="#fff3c2" toneMapped={false} /></mesh>}
      <Part p={[-0.47, 1.05, 0]} s={[0.22, 0.72, 0.3]} c={shirt} />
      <group ref={arm} position={[0.47, 1.36, 0]}><Part p={[0, -0.3, 0]} s={[0.22, 0.72, 0.3]} c={shirt} />
        {job === 'miner' && <group position={[0, -0.62, 0.35]}><Part p={[0, 0, 0]} s={[0.1, 0.1, 1]} c="#b98552" /><Part p={[0, 0, 0.5]} s={[0.12, 0.85, 0.14]} c="#c4d3e2" /></group>}
        {job === 'farmer' && <group position={[0, -0.6, 0.3]}><Part p={[0, 0.1, 0]} s={[0.08, 1.4, 0.08]} c="#b98552" /><Part p={[0, -0.6, 0.12]} s={[0.4, 0.1, 0.22]} c="#c4d3e2" /></group>}
        {job === 'builder' && <group ref={prop} position={[-0.3, -0.7, 0.3]}><Part p={[0, 0, 0]} s={[0.62, 0.62, 0.62]} c="#1c3563" /></group>}</group>
    </group></group>
  );
}

function Rig({ children }) {
  const g = useRef(null);
  const { camera, size } = useThree();
  useLayoutEffect(() => { camera.position.set(17, 11.5, 27); camera.lookAt(0, -0.7, 0); camera.zoom = Math.min(size.width / 20.5, size.height / 21); camera.updateProjectionMatrix(); }, [camera, size]);
  useFrame(({ clock, pointer }) => { const t = clock.elapsedTime; g.current.position.y = Math.sin(t * 0.7) * 0.18; g.current.rotation.y += (-0.12 + pointer.x * 0.16 - g.current.rotation.y) * 0.04; });
  return <group ref={g} rotation={[0, -0.12, 0]}>{children}</group>;
}

export default function Island({ onReady }) {
  const wrap = useRef(null);
  const [visible, setVisible] = useState(true);
  const data = useMemo(buildIsland, []);
  // Render berhenti total saat hero tidak terlihat atau tab disembunyikan.
  useEffect(() => { const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '80px' }); io.observe(wrap.current); return () => io.disconnect(); }, []);
  return (
    <div ref={wrap} className="absolute inset-0" aria-hidden>
      <Canvas orthographic shadows dpr={[1, 1.75]} frameloop={visible ? 'always' : 'never'} gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }} onCreated={() => requestAnimationFrame(() => requestAnimationFrame(onReady))}>
        <hemisphereLight args={['#ffffff', '#5b8fd0', 1.9]} />
        <directionalLight position={[9, 18, 12]} intensity={2.6} castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={14} shadow-camera-bottom={-14} shadow-bias={-0.0006} shadow-normalBias={0.04} />
        <Rig>
          <Voxels list={data.solid} /><Voxels list={data.glow} glow /><Leds list={data.leds} />
          <Worker job="miner" position={[-1.1, -4.5, 5]} rotation={-2.5} shirt="#0768db" trousers="#14264a" hat="#ffc933" />
          <Worker job="farmer" position={[1.9, 0.5, 5.2]} rotation={-0.9} shirt="#2fa983" trousers="#4b6486" hat="#f0c874" />
          <Worker job="builder" position={[3.7, 3.5, -2.2]} rotation={3.3} shirt="#f4f9fe" trousers="#0450b4" hat="#ffc933" />
        </Rig>
      </Canvas>
    </div>
  );
}
