import { Canvas } from '@react-three/fiber';
import { OrbitControls, Text } from '@react-three/drei';
import { useMemo } from 'react';
import { heatLevel, type RackReview } from '@/lib/racks';

// Warna kepadatan mengikuti skala heat 0–4 pada tema (teal).
const HEAT_COLORS = ['#e2e8f0', '#99f6e4', '#5eead4', '#14b8a6', '#0f766e'];
const heatColor = (level: number) => HEAT_COLORS[level] ?? '#e2e8f0';
const POST_COLOR = '#134e4a';
const BEAM_COLOR = '#f97316';
const WOOD_COLOR = '#d9b38c';

const RACK_W = 2.6;
const RACK_D = 1.2;
const GAP = 0.6;
const AISLE = 3.4;
const ROW_GAP = 2.2;

function RackUnit({ rack, x, z, side, maxQty, selected, onSelect }: {
  rack: RackReview; x: number; z: number; side: 'L' | 'R'; maxQty: number; selected: boolean; onSelect: (key: string) => void;
}) {
  const levels = rack.shelves.length ? rack.shelves : [{ level: 1, qty: 0, skuCount: 0, contribution: 0 }];
  const levelCount = Math.max(...levels.map(shelf => shelf.level), 1);
  const height = 0.45 + levelCount * 0.85;
  const color = heatColor(heatLevel(rack.qty, maxQty));
  const face = side === 'R' ? 1 : -1; // rak menghadap ke lorong
  return <group position={[x, 0, z]}>
    {/* Tiang besi di 4 sudut */}
    {([[-RACK_W / 2, -RACK_D / 2], [RACK_W / 2, -RACK_D / 2], [-RACK_W / 2, RACK_D / 2], [RACK_W / 2, RACK_D / 2]] as [number, number][]).map(([px, pz], i) => (
      <mesh key={i} position={[px, height / 2, pz]}>
        <boxGeometry args={[0.12, height, 0.12]} />
        <meshStandardMaterial color={POST_COLOR} />
      </mesh>
    ))}
    {/* Balok oranye + papan + isi per ambalan */}
    {Array.from({ length: levelCount }, (_, i) => i + 1).map(level => {
      const shelf = rack.shelves.find(item => item.level === level);
      const qty = shelf?.qty ?? 0;
      const y = 0.3 + (level - 1) * 0.85;
      const shelfColor = heatColor(heatLevel(qty, Math.max(1, ...rack.shelves.map(item => item.qty))));
      return <group key={level} position={[0, y, 0]}>
        <mesh position={[0, 0, RACK_D / 2 - 0.06]}><boxGeometry args={[RACK_W, 0.09, 0.1]} /><meshStandardMaterial color={BEAM_COLOR} /></mesh>
        <mesh position={[0, 0, -RACK_D / 2 + 0.06]}><boxGeometry args={[RACK_W, 0.09, 0.1]} /><meshStandardMaterial color={BEAM_COLOR} /></mesh>
        <mesh position={[0, 0.06, 0]}><boxGeometry args={[RACK_W - 0.1, 0.05, RACK_D - 0.1]} /><meshStandardMaterial color={WOOD_COLOR} /></mesh>
        {qty > 0 && <mesh position={[0, 0.32, 0]} onClick={event => { event.stopPropagation(); onSelect(rack.key); }}>
          <boxGeometry args={[RACK_W - 0.3, 0.45, RACK_D - 0.3]} />
          <meshStandardMaterial color={shelfColor} />
        </mesh>}
      </group>;
    })}
    {/* Nomor rak menghadap lorong */}
    <Text position={[0, height + 0.35, face * (RACK_D / 2 + 0.15)]} rotation={[0, side === 'R' ? 0 : Math.PI, 0]} fontSize={0.42} color={selected ? '#0f766e' : '#334155'} anchorX="center" anchorY="middle" outlineWidth={selected ? 0.02 : 0} outlineColor="#0f766e">
      {String(rack.rack)}
    </Text>
    {/* Bidang klik keseluruhan rak */}
    <mesh position={[0, height / 2, 0]} onClick={event => { event.stopPropagation(); onSelect(rack.key); }}>
      <boxGeometry args={[RACK_W, height, RACK_D]} />
      <meshStandardMaterial color={color} transparent opacity={selected ? 0.22 : 0.06} depthWrite={false} />
    </mesh>
  </group>;
}

export default function RackAisle3D({ racks, grid, selectedKey, onSelect }: {
  racks: RackReview[]; grid: (number | null)[][] | null; selectedKey: string | undefined; onSelect: (key: string) => void;
}) {
  const maxQty = Math.max(1, ...racks.map(rack => rack.qty));
  const placed = useMemo(() => {
    const result: { rack: RackReview; x: number; z: number; side: 'L' | 'R' }[] = [];
    for (const side of ['R', 'L'] as const) {
      const sideRacks = racks.filter(rack => rack.side === side);
      const sign = side === 'R' ? -1 : 1;
      if (grid) {
        // Mengikuti tabel: tiap baris grid menjadi baris rak terpisah, urutan kolom sesuai pola mengular.
        const cols = Math.max(...grid.map(line => line.length));
        const width = cols * (RACK_W + GAP) - GAP;
        grid.forEach((line, r) => line.forEach((num, c) => {
          const rack = num ? sideRacks.find(item => item.rack === num) : undefined;
          if (rack) result.push({ rack, x: c * (RACK_W + GAP) - width / 2 + RACK_W / 2, z: sign * (AISLE / 2 + r * (RACK_D + ROW_GAP)), side });
        }));
      } else {
        const ordered = [...sideRacks].sort((a, b) => a.rack - b.rack);
        const width = ordered.length * (RACK_W + GAP) - GAP;
        ordered.forEach((rack, i) => {
          result.push({ rack, x: i * (RACK_W + GAP) - width / 2 + RACK_W / 2, z: sign * AISLE / 2, side });
        });
      }
    }
    return result;
  }, [racks, grid]);
  const span = Math.max(8, ...placed.map(item => Math.abs(item.x) + RACK_W), ...placed.map(item => Math.abs(item.z) + RACK_D));
  return <div className="rack-3d" aria-label="Tampilan 3D lorong rak">
    <Canvas shadows camera={{ position: [span * 0.55, span * 0.5, span * 0.55], fov: 42 }} dpr={[1, 2]}>
      <color attach="background" args={['#f1f5f9']} />
      <ambientLight intensity={0.7} />
      <directionalLight position={[12, 18, 10]} intensity={1.2} castShadow />
      <directionalLight position={[-10, 12, -8]} intensity={0.4} />
      {/* Lantai lorong */}
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 0]} receiveShadow>
        <planeGeometry args={[span * 2.4, span * 2.4]} />
        <meshStandardMaterial color="#e2e8f0" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]}>
        <planeGeometry args={[span * 2.4, AISLE - RACK_D]} />
        <meshStandardMaterial color="#cbd5e1" />
      </mesh>
      {placed.map(item => <RackUnit key={item.rack.key} rack={item.rack} x={item.x} z={item.z} side={item.side} maxQty={maxQty} selected={selectedKey === item.rack.key} onSelect={onSelect} />)}
      <OrbitControls makeDefault enableDamping maxPolarAngle={Math.PI / 2.1} minDistance={4} maxDistance={span * 1.8} target={[0, 1, 0]} />
    </Canvas>
    <p className="rack-3d-hint">Seret untuk memutar · gulir untuk zoom · klik rak untuk melihat isinya</p>
  </div>;
}
