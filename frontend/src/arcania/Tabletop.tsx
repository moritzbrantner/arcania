import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PCFShadowMap } from "three";
import {
  Component,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { loadKit, type Kit } from "./board/kit";
import { Stage, type Pose } from "./board/stage";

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
// The picture reaches this many hexes over the arena's box on every side: the
// terrace's edge, the ruins behind it and light need room, the buttons do not.
const overhang = { x: 2.2, y: 2.1 };

type Surface = {
  pose: Pose;
  width: number;
  height: number;
  onFail: () => void;
  onReady: () => void;
};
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
function Camera({ width, onFail }: Pick<Surface, "width" | "onFail">) {
  const { camera, size, gl, invalidate } = useThree();
  useLayoutEffect(() => {
    camera.zoom = size.width / (width + 2 * overhang.x);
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
/** A processor that draws the picture itself has no time for idle motion. */
function drawnBySoftware(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(
    String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
  );
}
function Board({
  kit,
  pose,
  onReady,
}: { kit: Kit } & Omit<Surface, "width" | "height" | "onFail">) {
  const { scene, gl, invalidate } = useThree();
  const stage = useRef<Stage>(undefined);
  const latest = useRef(pose);
  latest.current = pose;
  const [still] = useState(
    () =>
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      drawnBySoftware(gl.getContext()),
  );
  useLayoutEffect(() => {
    const made = new Stage(kit, latest.current, still);
    made.root.position.y = -0.23;
    scene.add(made.root);
    stage.current = made;
    invalidate();
    onReady();
    return () => {
      stage.current = undefined;
      made.root.removeFromParent();
      made.dispose();
    };
  }, [kit, scene, still, invalidate, onReady]);
  useLayoutEffect(() => {
    stage.current?.show(pose);
    invalidate();
  }, [pose, invalidate]);
  useEffect(() => {
    if (still) return;
    // Breathing takes half the frames, a fight takes all of them. A hidden
    // tab gets none.
    let frame = 0;
    let odd = false;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      odd = !odd;
      if (odd || stage.current?.busy) invalidate();
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [still, invalidate]);
  useFrame((_, delta) => {
    // A still board takes one long step to where everything ends.
    stage.current?.update(still ? 2 : Math.min(delta, 0.1));
  });
  return null;
}
export function Tabletop({ pose, width, height, onFail, onReady }: Surface) {
  const [kit, setKit] = useState<Kit>();
  useEffect(() => {
    let shown = true;
    loadKit().then(
      (loaded) => shown && setKit(loaded),
      () => shown && onFail(),
    );
    return () => {
      shown = false;
    };
  }, [onFail]);
  const { v } = pose;
  const reach = v.radius + 2.5;
  const [shadows] = useState((): [number, number] =>
    matchMedia("(pointer: coarse)").matches ? [1024, 1024] : [2048, 2048],
  );
  return (
    <Boundary onFail={onFail}>
      <div
        className="stage"
        style={{
          inset: `${(-100 * overhang.y) / height}% ${(-100 * overhang.x) / width}%`,
        }}
      >
        <Canvas
          style={{ pointerEvents: "none" }}
          orthographic
          flat
          camera={{
            position: [0, 12 * pitch, 12 * depth],
            near: 0.1,
            far: 40,
          }}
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
          <hemisphereLight args={["#cfeaff", "#33463f", 1.5]} />
          <directionalLight
            castShadow
            position={[-4, 8, 4.5]}
            intensity={2.5}
            color="#ffe9c8"
            shadow-mapSize={shadows}
            shadow-camera-left={-reach}
            shadow-camera-right={reach}
            shadow-camera-top={reach}
            shadow-camera-bottom={-reach}
            shadow-normalBias={0.02}
          />
          <directionalLight
            position={[4, 4, -6]}
            color="#7fe4ff"
            intensity={1.5}
          />
          {kit && (
            <Board
              key={[v.radius, v.seed, v.id, v.seats.length].join()}
              kit={kit}
              pose={pose}
              onReady={onReady}
            />
          )}
        </Canvas>
      </div>
    </Boundary>
  );
}
