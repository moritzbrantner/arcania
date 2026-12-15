import { Canvas, useThree } from "@react-three/fiber";
import { CanvasTexture, SRGBColorSpace, PCFShadowMap } from "three";
import {
  Component,
  useEffect,
  useMemo,
  useLayoutEffect,
  type ReactNode,
} from "react";
import type { Piece } from "./engine";

const pitch = 0.68;
const depth = Math.sqrt(1 - pitch * pitch);
const row = Math.sqrt(3) / 2;
// The DOM Hex buttons and the fixed orthographic camera share this projection.
export function framing(n: number) {
  const width = n + 0.1;
  const height = (n - 1) * row * pitch + 1.62;
  return {
    width,
    height,
    ratio: width / height,
    center: 50 + (100 * 0.23 * depth) / height,
    step: (row * pitch * 100) / height,
  };
}
type Tile = {
  x: number;
  y: number;
  piece: Piece | undefined;
  design: number;
  building: string | undefined;
  target: boolean;
  selected: boolean;
  pending: boolean;
};
type Surface = { tiles: Tile[]; width: number; onFail: () => void };
class Boundary extends Component<{ children: ReactNode; onFail: () => void }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
function Camera({ width, onFail }: Omit<Surface, "tiles">) {
  const { camera, size, gl, invalidate } = useThree();
  useLayoutEffect(() => {
    camera.zoom = size.width / width;
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, invalidate, size.width, width]);
  useLayoutEffect(() => {
    const canvas = gl.domElement;
    canvas.addEventListener("webglcontextlost", onFail);
    return () => canvas.removeEventListener("webglcontextlost", onFail);
  }, [gl, onFail]);
  return null;
}
const bronze = "#af7d38";
const gold = "#ffd47a";
const slate = "#16333e";
function Disk({
  r,
  y,
  h,
  color,
  segments = 32,
  top = r,
}: {
  r: number;
  y: number;
  h: number;
  color: string;
  segments?: number;
  top?: number;
}) {
  return (
    <mesh position-y={y} receiveShadow castShadow>
      <cylinderGeometry args={[top, r, h, segments]} />
      <meshStandardMaterial
        color={color}
        metalness={0.28}
        roughness={0.56}
        flatShading
      />
    </mesh>
  );
}
function Gem({ color, size }: { color: string; size: number }) {
  return (
    <mesh scale={[size, size * 1.65, size]} castShadow>
      <octahedronGeometry />
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.42}
        flatShading
      />
    </mesh>
  );
}
function Figure({ p, design }: { p: Piece; design: number }) {
  const ally = p.owner % 2 === 0;
  const glow = ally ? "#42fff1" : "#ff7547";
  const cloth = ally ? "#047b87" : "#bc3024";
  const hero = p.unit === null;
  const metal = hero ? gold : "#becfd3";
  const hood = [
    "#1d9196",
    "#ff5f25",
    "#9977d6",
    "#50854c",
    "#753dad",
    "#ac553c",
    "#38784e",
    "#aa7548",
    "#c34c18",
    "#608390",
    "#478bd0",
    "#edbd65",
  ][design];
  return (
    <group rotation-y={ally ? -0.55 : 0.55}>
      <Disk y={0.04} r={0.37} h={0.08} color={bronze} />
      <Disk y={0.095} r={0.35} h={0.04} color={glow} />
      <Disk y={0.135} r={0.34} top={0.3} h={0.05} color={slate} />
      <group position-y={0.16} scale={hero ? 1 : 0.76}>
        <Disk
          y={0.17}
          r={0.28}
          top={0.115}
          h={0.34}
          segments={10}
          color={cloth}
        />
        <Disk
          y={0.025}
          r={0.28}
          top={0.27}
          h={0.033}
          segments={10}
          color={metal}
        />
        <Disk y={0.29} r={0.16} h={0.05} color={bronze} />
        <Disk y={0.4} r={0.15} top={0.2} h={0.18} segments={8} color={cloth} />
        {[-1, 1].map((side) => (
          <group
            key={side}
            position={[side * 0.19, 0.45, 0]}
            rotation-z={side * 0.35}
          >
            <Disk
              y={0}
              r={0.123}
              top={0.078}
              h={0.11}
              segments={8}
              color={metal}
            />
            <Disk y={-0.1} r={0.07} top={0.085} h={0.14} color={cloth} />
          </group>
        ))}
        <mesh
          position={[0, 0.63, -0.018]}
          scale={[0.19, 0.225, 0.18]}
          castShadow
        >
          <dodecahedronGeometry />
          <meshStandardMaterial color={hood} flatShading />
        </mesh>
        <mesh position={[0, 0.635, 0.109]} scale={[0.14, 0.145, 0.085]}>
          <sphereGeometry args={[1, 10, 8]} />
          <meshStandardMaterial color="#101c29" />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.054, 0.67, 0.184]}>
            <sphereGeometry args={[0.018, 8, 6]} />
            <meshBasicMaterial color={glow} />
          </mesh>
        ))}
        <Disk y={0.737} r={0.189} h={0.033} color={metal} />
        {hero &&
          [-1, 0, 1].map((j) => (
            <mesh
              key={j}
              position={[j * 0.113, 0.79, j === 0 ? 0.146 : 0.09]}
              rotation-z={-j * 0.35}
            >
              <coneGeometry args={[0.048, j === 0 ? 0.19 : 0.14, 5]} />
              <meshStandardMaterial color={gold} />
            </mesh>
          ))}
        <group position={[0.284, 0, 0.105]} rotation-z={-0.08}>
          <Disk y={0.39} r={0.025} h={0.8} color={metal} />
          <Disk y={0.765} r={0.066} top={0.084} h={0.06} color={bronze} />
          <group position-y={0.894}>
            <Gem color={glow} size={0.085} />
          </group>
        </group>
        <group position={[-0.19, 0.29, 0.145]} rotation-x={Math.PI / 2}>
          <Disk y={0} r={0.157} h={0.05} segments={6} color={metal} />
          <Disk y={0.035} r={0.126} h={0.032} segments={6} color={cloth} />
          <Gem color={glow} size={0.052} />
        </group>
      </group>
    </group>
  );
}
function Landmark({ name, occupied }: { name: string; occupied: boolean }) {
  return (
    <group>
      <Disk y={0.035} r={0.424} h={0.07} segments={6} color={bronze} />
      <Disk y={0.077} r={0.382} h={0.035} color={slate} />
      {name === "mana-well" && (
        <mesh rotation-x={-Math.PI / 2} position-y={0.099}>
          <ringGeometry args={[0.344, 0.386, 32]} />
          <meshBasicMaterial color="#6fffea" />
        </mesh>
      )}
      {!occupied && (
        <>
          <Disk y={0.128} r={0.29} top={0.235} h={0.076} color={gold} />
          {name === "mana-well" ? (
            <group>
              <Disk y={0.17} r={0.212} h={0.018} color="#08b6c4" />
              {[0, 1, 2, 3].map((i) => (
                <group key={i} rotation-y={(i * Math.PI) / 2}>
                  <mesh position={[0.096, 0.18, 0]} scale-y={1.8}>
                    <torusGeometry args={[0.088, 0.014, 6, 12, Math.PI]} />
                    <meshBasicMaterial color="#87ffff" />
                  </mesh>
                </group>
              ))}
              <group position-y={0.46}>
                <Gem size={0.122} color="#56ffe8" />
              </group>
            </group>
          ) : (
            <Disk
              y={0.37}
              r={0.21}
              top={0.165}
              h={0.44}
              segments={8}
              color="#87a7af"
            />
          )}
          {Array.from({ length: 6 }, (_, i) => (
            <group key={i} rotation-y={(Math.PI * i) / 3}>
              <group position-z={0.32}>
                <Disk
                  y={0.18}
                  r={0.044}
                  top={0.022}
                  h={0.24}
                  color={gold}
                  segments={5}
                />
              </group>
            </group>
          ))}
        </>
      )}
    </group>
  );
}
// One shared inlaid stone face for every Hex. The cap UVs span the diameter.
function stoneFace() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const light = ctx.createRadialGradient(114, 95, 16, 128, 128, 130);
  light.addColorStop(0, "#ffffff");
  light.addColorStop(0.7, "#d1dada");
  light.addColorStop(1, "#829797");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 256, 256);
  const pixels = ctx.getImageData(0, 0, 256, 256);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = ((Math.imul(i, 2654435761) >>> 24) - 128) * 0.11;
    for (let c = 0; c < 3; c++) {
      pixels.data[i + c] += grain;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  ctx.strokeStyle = "#f8ffe6a3";
  ctx.lineWidth = 2;
  ctx.translate(128, 128);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    ctx.lineTo(0, 117);
    ctx.rotate(Math.PI / 3);
  }
  ctx.closePath();
  ctx.stroke();
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(-14, 102);
    ctx.lineTo(0, 109);
    ctx.lineTo(14, 102);
    ctx.stroke();
  }
  ctx.rotate(Math.PI / 4);
  ctx.strokeRect(-6, -6, 12, 12);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}
function Slab({ tile: t, map }: { tile: Tile; map: CanvasTexture }) {
  const tint = ["#4d828b", "#43777c", "#558688", "#4b7584"][
    Math.abs(3 * t.x + t.y) % 4
  ];
  let face = tint;
  if (t.pending) {
    face = "#b55433";
  }
  if (t.selected) {
    face = "#4ea6ae";
  }
  if (t.target) {
    face = "#bb8738";
  }
  return (
    <group position={[t.x + t.y / 2, -0.23, t.y * row]}>
      <Disk r={0.571} y={-0.143} h={0.21} color={slate} segments={6} />
      <Disk
        r={0.571}
        top={0.546}
        y={-0.04}
        h={0.046}
        color={t.target || t.selected ? gold : bronze}
        segments={6}
      />
      <mesh position-y={-0.016} receiveShadow>
        <cylinderGeometry args={[0.53, 0.55, 0.032, 6]} />
        <meshStandardMaterial
          color={face}
          map={map}
          roughness={0.71}
          metalness={0.16}
          flatShading
        />
      </mesh>
      {t.target && (
        <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
          <ringGeometry args={[0.41, 0.462, 6, 1, Math.PI / 6]} />
          <meshBasicMaterial color="#ffec94" />
        </mesh>
      )}
      {t.building && <Landmark name={t.building} occupied={!!t.piece} />}
      {t.piece && (
        <group position-y={t.building ? 0.1 : 0}>
          <Figure p={t.piece} design={t.design} />
        </group>
      )}
    </group>
  );
}
export function Tabletop({ tiles, width, onFail }: Surface) {
  const stone = useMemo(stoneFace, []);
  useEffect(() => () => stone.dispose(), [stone]);
  return (
    <Boundary onFail={onFail}>
      <Canvas
        orthographic
        camera={{ position: [0, 12 * pitch, 12 * depth], near: 0.1, far: 40 }}
        frameloop="demand"
        shadows={{ type: PCFShadowMap }}
        dpr={[1, 1.75]}
        gl={{ alpha: true, antialias: true }}
        ref={(canvas) => {
          if (
            canvas &&
            !canvas.getContext("webgl2", { alpha: true, antialias: true })
          ) {
            onFail();
          }
        }}
      >
        <Camera width={width} onFail={onFail} />
        <hemisphereLight args={["#d7f6ff", "#617e90", 1.4]} />
        <directionalLight
          castShadow
          position={[-4, 8, 4]}
          intensity={2.25}
          color="#ffedcd"
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-6}
          shadow-camera-right={6}
          shadow-camera-top={6}
          shadow-camera-bottom={-6}
          shadow-normalBias={0.012}
        />
        <directionalLight
          position={[3, 3, -4]}
          color="#83efff"
          intensity={1.6}
        />
        {tiles.map((t) => (
          <Slab map={stone} tile={t} key={t.x + "," + t.y} />
        ))}
      </Canvas>
    </Boundary>
  );
}
