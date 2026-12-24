import Phaser from 'phaser';
import type { ElementType, PortraitKey } from '../types/gameTypes';

export const ELEMENT_TEXTURE_KEY: Record<ElementType, string> = {
  SUN_CIRCLE: 'rune_sun',
  LEAF_DIAMOND: 'rune_leaf',
  FROST_HEX: 'rune_frost',
  FLAME_TRIANGLE: 'rune_flame',
  SHADOW_CRESCENT: 'rune_shadow',
  BLOOD_SIGIL: 'rune_blood'
};

export const PORTRAIT_TEXTURE_KEY: Record<PortraitKey, string> = {
  naive_happy: 'portrait_naive_happy',
  cursed_shock: 'portrait_cursed_shock',
  weary_cracked: 'portrait_weary_cracked',
  fading_ghost: 'portrait_fading_ghost',
  hollow_smile: 'portrait_hollow_smile',
  sovereign: 'portrait_sovereign',
  free_traveler: 'portrait_free_traveler',
  empty: 'portrait_empty'
};

export const PORTRAIT_CRACK_TEXTURE_KEY: Record<1 | 2 | 3, string> = {
  1: 'portrait_crack_1',
  2: 'portrait_crack_2',
  3: 'portrait_crack_3'
};

export class ProceduralAssets {
  public static generateAll(scene: Phaser.Scene): void {
    this.generateRunes(scene);
    this.generateObstacles(scene);
    this.generateQuestionBoxes(scene);
    this.generateMagicCircle(scene);
    this.generatePrincessPortraits(scene);
    this.generatePortraitCracks(scene);
    this.generateGoldenButterfly(scene);
    this.generateParticles(scene);
  }

  private static makeTexture(
    scene: Phaser.Scene,
    key: string,
    width: number,
    height: number,
    drawFn: (g: Phaser.GameObjects.Graphics) => void
  ): void {
    if (scene.textures.exists(key)) {
      return;
    }
    const g = scene.add.graphics();
    g.setVisible(false);
    drawFn(g);
    g.generateTexture(key, width, height);
    g.destroy();
  }

  private static generateRunes(scene: Phaser.Scene): void {
    // 1. SUN_CIRCLE — Radiant Golden Circle (#F59E0B) with 8 rays and 1px dark rim
    this.makeTexture(scene, 'rune_sun', 32, 32, (g) => {
      // Rays
      g.fillStyle(0x18181b, 1);
      g.fillRect(14, 1, 4, 30);
      g.fillRect(1, 14, 30, 4);
      g.fillStyle(0xf59e0b, 1);
      g.fillRect(15, 2, 2, 28);
      g.fillRect(2, 15, 28, 2);

      // Diagonal ray pixels
      g.fillStyle(0xd97706, 1);
      g.fillRect(5, 5, 3, 3);
      g.fillRect(24, 5, 3, 3);
      g.fillRect(5, 24, 3, 3);
      g.fillRect(24, 24, 3, 3);

      // Outer 1px dark outline circle
      g.fillStyle(0x18181b, 1);
      g.fillCircle(16, 16, 10);
      // Warm amber body
      g.fillStyle(0xf59e0b, 1);
      g.fillCircle(16, 16, 9);
      // Inner solar highlight ring
      g.fillStyle(0xfbbf24, 1);
      g.fillCircle(15, 15, 6);
      // Core glow
      g.fillStyle(0xfef08a, 1);
      g.fillRect(13, 12, 4, 4);
      g.fillStyle(0xffffff, 1);
      g.fillRect(13, 12, 2, 2);
    });

    // 2. LEAF_DIAMOND — Crisp Emerald Diamond (#10B981) with botanical vein
    this.makeTexture(scene, 'rune_leaf', 32, 32, (g) => {
      const outer = [
        new Phaser.Geom.Point(16, 2),
        new Phaser.Geom.Point(30, 16),
        new Phaser.Geom.Point(16, 30),
        new Phaser.Geom.Point(2, 16)
      ];
      const body = [
        new Phaser.Geom.Point(16, 4),
        new Phaser.Geom.Point(28, 16),
        new Phaser.Geom.Point(16, 28),
        new Phaser.Geom.Point(4, 16)
      ];
      const inner = [
        new Phaser.Geom.Point(16, 7),
        new Phaser.Geom.Point(24, 16),
        new Phaser.Geom.Point(16, 25),
        new Phaser.Geom.Point(8, 16)
      ];

      g.fillStyle(0x09090b, 1);
      g.fillPoints(outer, true);
      g.fillStyle(0x059669, 1);
      g.fillPoints(body, true);
      g.fillStyle(0x10b981, 1);
      g.fillPoints(inner, true);

      // Bright botanical central stem & veins
      g.fillStyle(0xa7f3d0, 1);
      g.fillRect(15, 8, 2, 16);
      g.fillRect(11, 13, 4, 2);
      g.fillRect(17, 13, 4, 2);
      g.fillRect(12, 18, 3, 2);
      g.fillRect(17, 18, 3, 2);
      g.fillStyle(0xecfdf5, 1);
      g.fillRect(14, 9, 2, 3);
    });

    // 3. FROST_HEX — Crystalline Sky Hexagon (#38BDF8) with snowflake core
    this.makeTexture(scene, 'rune_frost', 32, 32, (g) => {
      const hex = (r: number) => {
        const pts: Phaser.Geom.Point[] = [];
        for (let i = 0; i < 6; i++) {
          const angle = (Math.PI / 3) * i - Math.PI / 2;
          pts.push(
            new Phaser.Geom.Point(
              Math.round(16 + Math.cos(angle) * r),
              Math.round(16 + Math.sin(angle) * r)
            )
          );
        }
        return pts;
      };

      g.fillStyle(0x0c1929, 1);
      g.fillPoints(hex(14), true);
      g.fillStyle(0x0284c7, 1);
      g.fillPoints(hex(12.5), true);
      g.fillStyle(0x38bdf8, 1);
      g.fillPoints(hex(10.5), true);

      // Ice crystal cross motif
      g.fillStyle(0xe0f2fe, 1);
      g.fillRect(15, 7, 2, 18);
      g.fillRect(7, 15, 18, 2);
      g.fillRect(10, 10, 2, 2);
      g.fillRect(20, 10, 2, 2);
      g.fillRect(10, 20, 2, 2);
      g.fillRect(20, 20, 2, 2);
      g.fillStyle(0xffffff, 1);
      g.fillRect(14, 14, 4, 4);
    });

    // 4. FLAME_TRIANGLE — Fiery Orange Triangle (#F97316) with ember tongue
    this.makeTexture(scene, 'rune_flame', 32, 32, (g) => {
      const outer = [
        new Phaser.Geom.Point(16, 2),
        new Phaser.Geom.Point(30, 28),
        new Phaser.Geom.Point(2, 28)
      ];
      const body = [
        new Phaser.Geom.Point(16, 5),
        new Phaser.Geom.Point(27, 26),
        new Phaser.Geom.Point(5, 26)
      ];
      const inner = [
        new Phaser.Geom.Point(16, 10),
        new Phaser.Geom.Point(22, 24),
        new Phaser.Geom.Point(10, 24)
      ];

      g.fillStyle(0x18181b, 1);
      g.fillPoints(outer, true);
      g.fillStyle(0xea580c, 1);
      g.fillPoints(body, true);
      g.fillStyle(0xf97316, 1);
      g.fillPoints(inner, true);

      // Bright yellow-white flame tongue
      g.fillStyle(0xfde047, 1);
      g.fillRect(14, 14, 4, 9);
      g.fillRect(13, 18, 6, 5);
      g.fillStyle(0xfef9c3, 1);
      g.fillRect(15, 19, 2, 4);
    });

    // 5. SHADOW_CRESCENT — Deep Violet Crescent Moon (#8B5CF6) with star glint
    this.makeTexture(scene, 'rune_shadow', 32, 32, (g) => {
      // Dark crescent silhouette built from pixel blocks for razor-sharp pixel art
      const outerR = 12;
      const cx = 15;
      const cy = 16;
      const cutX = 20;
      const cutY = 14;
      const cutR = 9;

      for (let y = 2; y < 30; y++) {
        for (let x = 2; x < 30; x++) {
          const dOut = Math.hypot(x - cx, y - cy);
          const dCut = Math.hypot(x - cutX, y - cutY);
          const inCrescent = dOut <= outerR && dCut >= cutR;
          const inBorder = dOut <= outerR + 1.4 && dCut >= cutR - 1.3;
          if (inCrescent) {
            const highlight = dOut <= outerR - 2 && x < 14;
            g.fillStyle(highlight ? 0xa78bfa : 0x8b5cf6, 1);
            g.fillRect(x, y, 1, 1);
          } else if (inBorder) {
            g.fillStyle(0x1e1036, 1);
            g.fillRect(x, y, 1, 1);
          }
        }
      }

      // Small nocturnal 4-point star inside the crescent arc
      g.fillStyle(0x1e1036, 1);
      g.fillRect(21, 10, 5, 5);
      g.fillStyle(0xede9fe, 1);
      g.fillRect(23, 9, 1, 7);
      g.fillRect(20, 12, 7, 1);
      g.fillStyle(0xffffff, 1);
      g.fillRect(23, 12, 1, 1);
    });

    // 6. BLOOD_SIGIL — Fractured Crimson Forbidden Seal (#BE123C) with black rim
    this.makeTexture(scene, 'rune_blood', 32, 32, (g) => {
      // Spiked octagonal dark seal
      const pts = [
        new Phaser.Geom.Point(10, 3),
        new Phaser.Geom.Point(22, 3),
        new Phaser.Geom.Point(29, 10),
        new Phaser.Geom.Point(29, 22),
        new Phaser.Geom.Point(22, 29),
        new Phaser.Geom.Point(10, 29),
        new Phaser.Geom.Point(3, 22),
        new Phaser.Geom.Point(3, 10)
      ];
      const inner = [
        new Phaser.Geom.Point(11, 5),
        new Phaser.Geom.Point(21, 5),
        new Phaser.Geom.Point(27, 11),
        new Phaser.Geom.Point(27, 21),
        new Phaser.Geom.Point(21, 27),
        new Phaser.Geom.Point(11, 27),
        new Phaser.Geom.Point(5, 21),
        new Phaser.Geom.Point(5, 11)
      ];

      g.fillStyle(0x09090b, 1);
      g.fillPoints(pts, true);
      g.fillStyle(0x881337, 1);
      g.fillPoints(inner, true);

      // Crimson core slab
      g.fillStyle(0xbe123c, 1);
      g.fillRect(8, 8, 16, 16);

      // Dark obsidian cracks across seal
      g.fillStyle(0x09090b, 1);
      g.fillRect(7, 15, 18, 2);
      g.fillRect(15, 7, 2, 18);
      g.fillRect(10, 10, 2, 5);
      g.fillRect(20, 17, 2, 5);

      // Glowing crimson pulse in fissures
      g.fillStyle(0xfda4af, 1);
      g.fillRect(14, 14, 4, 4);
      g.fillStyle(0xfff1f2, 1);
      g.fillRect(15, 15, 2, 2);
      g.fillStyle(0xf43f5e, 1);
      g.fillRect(11, 11, 2, 2);
      g.fillRect(19, 19, 2, 2);
    });
  }

  private static generateObstacles(scene: Phaser.Scene): void {
    // obs_ice_1 — thin translucent frost casing
    this.makeTexture(scene, 'obs_ice_1', 32, 32, (g) => {
      g.lineStyle(2, 0x7dd3fc, 0.95);
      g.strokeRect(1, 1, 30, 30);
      g.fillStyle(0xbae6fd, 0.28);
      g.fillRect(2, 2, 28, 28);
      g.fillStyle(0xe0f2fe, 0.85);
      g.fillRect(4, 4, 6, 2);
      g.fillRect(4, 4, 2, 6);
      g.fillRect(22, 26, 6, 2);
      g.fillRect(26, 22, 2, 6);
    });

    // obs_ice_2 — thick reinforced glacier seal
    this.makeTexture(scene, 'obs_ice_2', 32, 32, (g) => {
      g.fillStyle(0x0284c7, 0.55);
      g.fillRect(1, 1, 30, 30);
      g.lineStyle(3, 0xe0f2fe, 0.95);
      g.strokeRect(2, 2, 28, 28);
      g.fillStyle(0x0c4a6e, 0.7);
      g.fillRect(0, 0, 6, 6);
      g.fillRect(26, 0, 6, 6);
      g.fillRect(0, 26, 6, 6);
      g.fillRect(26, 26, 6, 6);
      g.fillStyle(0xffffff, 0.85);
      g.fillRect(7, 7, 4, 2);
      g.fillRect(21, 23, 4, 2);
    });

    // obs_lock — medieval iron gate bars & padlock
    this.makeTexture(scene, 'obs_lock', 32, 32, (g) => {
      g.lineStyle(2, 0x0f172a, 1);
      g.strokeRect(1, 1, 30, 30);
      g.fillStyle(0x475569, 0.9);
      g.fillRect(5, 2, 3, 28);
      g.fillRect(24, 2, 3, 28);
      g.fillRect(2, 14, 28, 4);
      // Center padlock
      g.fillStyle(0x0f172a, 1);
      g.fillRect(10, 11, 12, 12);
      g.fillStyle(0x94a3b8, 1);
      g.fillRect(11, 12, 10, 10);
      g.fillStyle(0x0f172a, 1);
      g.fillRect(15, 15, 2, 5);
    });

    // obs_sand — oblivion sand layer
    this.makeTexture(scene, 'obs_sand', 32, 32, (g) => {
      g.fillStyle(0xa88456, 0.85);
      g.fillRect(1, 1, 30, 30);
      g.lineStyle(1, 0x5c4429, 1);
      g.strokeRect(1, 1, 30, 30);
      for (let y = 3; y < 29; y += 3) {
        for (let x = 3; x < 29; x += 4) {
          g.fillStyle((x + y) % 2 === 0 ? 0xd6b484 : 0x785937, 0.9);
          g.fillRect(x + (y % 2), y, 2, 2);
        }
      }
    });
  }

  private static generateQuestionBoxes(scene: Phaser.Scene): void {
    for (let damage = 0; damage <= 2; damage++) {
      this.makeTexture(scene, `question_box_${damage}`, 32, 32, (g) => {
        // Dark carved obsidian stone slab
        g.fillStyle(0x09090b, 1);
        g.fillRect(0, 0, 32, 32);
        g.fillStyle(damage === 2 ? 0x27131a : 0x1c1917, 1);
        g.fillRect(2, 2, 28, 28);
        g.lineStyle(2, damage === 2 ? 0xbe123c : damage === 1 ? 0xb45309 : 0x57534e, 1);
        g.strokeRect(3, 3, 26, 26);

        // Pixel "?" glyph
        const qColor = damage === 2 ? 0xfda4af : damage === 1 ? 0xfbbf24 : 0xfef3c7;
        g.fillStyle(qColor, 1);
        g.fillRect(11, 7, 10, 3);
        g.fillRect(19, 10, 3, 4);
        g.fillRect(15, 14, 6, 3);
        g.fillRect(14, 17, 3, 3);
        g.fillRect(14, 22, 3, 3);

        // Damage fissures
        if (damage >= 1) {
          g.fillStyle(0x09090b, 1);
          g.fillRect(4, 9, 7, 2);
          g.fillRect(9, 11, 2, 6);
        }
        if (damage >= 2) {
          g.fillStyle(0xbe123c, 1);
          g.fillRect(4, 9, 6, 1);
          g.fillRect(21, 18, 7, 2);
          g.fillRect(21, 12, 2, 12);
          g.fillStyle(0xf43f5e, 1);
          g.fillRect(22, 19, 5, 1);
        }
      });
    }
  }

  private static generateMagicCircle(scene: Phaser.Scene): void {
    const size = 312;
    const c = size / 2;
    this.makeTexture(scene, 'magic_circle', size, size, (g) => {
      // Outer rings
      g.lineStyle(2, 0xffffff, 0.72);
      g.strokeCircle(c, c, 148);
      g.lineStyle(1, 0xffffff, 0.45);
      g.strokeCircle(c, c, 138);
      g.lineStyle(2, 0xffffff, 0.55);
      g.strokeCircle(c, c, 104);
      g.lineStyle(1, 0xffffff, 0.35);
      g.strokeCircle(c, c, 64);

      // 12 radial medieval rune ticks between outer rings
      g.lineStyle(2, 0xffffff, 0.55);
      for (let i = 0; i < 12; i++) {
        const a = (Math.PI * 2 * i) / 12;
        const x1 = Math.round(c + Math.cos(a) * 138);
        const y1 = Math.round(c + Math.sin(a) * 138);
        const x2 = Math.round(c + Math.cos(a) * 148);
        const y2 = Math.round(c + Math.sin(a) * 148);
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.strokePath();
      }

      // Inscribed hexagram (two opposing triangles)
      const drawTriangle = (offsetAngle: number, radius: number) => {
        g.beginPath();
        for (let i = 0; i <= 3; i++) {
          const a = offsetAngle + (Math.PI * 2 * i) / 3;
          const px = Math.round(c + Math.cos(a) * radius);
          const py = Math.round(c + Math.sin(a) * radius);
          if (i === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.strokePath();
      };

      g.lineStyle(1.5, 0xffffff, 0.42);
      drawTriangle(-Math.PI / 2, 136);
      drawTriangle(Math.PI / 2, 136);

      // 8 cardinal alchemical nodes
      g.fillStyle(0xffffff, 0.75);
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        const nx = Math.round(c + Math.cos(a) * 104);
        const ny = Math.round(c + Math.sin(a) * 104);
        g.fillRect(nx - 2, ny - 2, 5, 5);
      }
    });
  }

  private static generatePrincessPortraits(scene: Phaser.Scene): void {
    const keys: PortraitKey[] = [
      'naive_happy',
      'cursed_shock',
      'weary_cracked',
      'fading_ghost',
      'hollow_smile',
      'sovereign',
      'free_traveler',
      'empty'
    ];

    for (const mood of keys) {
      this.makeTexture(scene, PORTRAIT_TEXTURE_KEY[mood], 64, 64, (g) => {
        const p = (gx: number, gy: number, w: number, h: number, color: number, alpha = 1) => {
          g.fillStyle(color, alpha);
          g.fillRect(gx * 2, gy * 2, w * 2, h * 2);
        };

        // Frame colors per mood
        const bgMap: Record<PortraitKey, number> = {
          naive_happy: 0xfce7f3,
          cursed_shock: 0x1e293b,
          weary_cracked: 0x292524,
          fading_ghost: 0x18181b,
          hollow_smile: 0xff9ce3,
          sovereign: 0x1e1b4b,
          free_traveler: 0x38bdf8,
          empty: 0x141414
        };
        const rimMap: Record<PortraitKey, number> = {
          naive_happy: 0xec4899,
          cursed_shock: 0x64748b,
          weary_cracked: 0x78716c,
          fading_ghost: 0x52525b,
          hollow_smile: 0xff1493,
          sovereign: 0xf59e0b,
          free_traveler: 0xfde68a,
          empty: 0x3f3f46
        };

        // Outer border & background
        p(0, 0, 32, 32, 0x09090b);
        p(1, 1, 30, 30, rimMap[mood]);
        p(2, 2, 28, 28, bgMap[mood]);

        // Dawn horizon for free traveler
        if (mood === 'free_traveler') {
          p(2, 18, 28, 12, 0xfde68a);
        }

        // Empty ending: cracked silent stone with dust streaks, no princess
        if (mood === 'empty') {
          p(6, 10, 9, 1, 0x3f3f46);
          p(14, 15, 11, 1, 0x52525b);
          p(8, 22, 13, 1, 0x3f3f46);
          // Stone cracks
          p(4, 4, 1, 7, 0x09090b);
          p(5, 10, 4, 1, 0x09090b);
          p(24, 18, 1, 8, 0x09090b);
          return;
        }

        const isGhost = mood === 'fading_ghost';
        const alpha = isGhost ? 0.65 : 1;
        const hairColor = isGhost ? 0x94a3b8 : mood === 'weary_cracked' ? 0xb48a5a : 0xeab308;
        const hairShade = isGhost ? 0x64748b : 0xa16207;
        const skinColor = isGhost ? 0xcbd5e1 : mood === 'cursed_shock' || mood === 'weary_cracked' ? 0xf1e4dc : 0xfde6d8;
        const dressColor =
          mood === 'sovereign'
            ? 0x7f1d1d
            : mood === 'free_traveler'
              ? 0x0f766e
              : mood === 'naive_happy' || mood === 'hollow_smile'
                ? 0xf472b6
                : 0x475569;

        // Back hair
        p(9, 8, 14, 17, hairShade, alpha);
        p(10, 7, 12, 16, hairColor, alpha);

        // Shoulders & royal cloak/dress
        p(8, 24, 16, 6, dressColor, alpha);
        p(13, 24, 6, 3, 0xfef3c7, alpha);

        // Neck & face
        p(14, 21, 4, 3, skinColor, alpha);
        p(11, 11, 10, 10, skinColor, alpha);

        // Front bangs
        p(10, 8, 12, 4, hairColor, alpha);
        p(10, 11, 2, 4, hairColor, alpha);
        p(20, 11, 2, 4, hairColor, alpha);

        // Crown / Tiara (absent on free_traveler!)
        if (mood === 'sovereign') {
          p(10, 5, 12, 3, 0xf59e0b);
          p(10, 3, 2, 2, 0xfef08a);
          p(15, 2, 2, 3, 0xfef08a);
          p(20, 3, 2, 2, 0xfef08a);
          p(15, 5, 2, 2, 0xbe123c);
        } else if (mood !== 'free_traveler') {
          p(12, 6, 8, 2, isGhost ? 0x94a3b8 : 0xfbbf24, alpha);
          p(15, 5, 2, 1, mood === 'naive_happy' || mood === 'hollow_smile' ? 0xec4899 : 0xbe123c, alpha);
        }

        // Eyes & expressions
        if (mood === 'naive_happy') {
          p(12, 14, 2, 2, 0x1e1b4b);
          p(18, 14, 2, 2, 0x1e1b4b);
          p(12, 14, 1, 1, 0xffffff);
          p(18, 14, 1, 1, 0xffffff);
          p(11, 16, 2, 1, 0xf9a8d4);
          p(19, 16, 2, 1, 0xf9a8d4);
          p(14, 18, 4, 1, 0xbe185d);
        } else if (mood === 'cursed_shock') {
          p(12, 13, 2, 3, 0x09090b);
          p(18, 13, 2, 3, 0x09090b);
          p(12, 14, 1, 1, 0xf8fafc);
          p(18, 14, 1, 1, 0xf8fafc);
          p(15, 18, 2, 2, 0x7f1d1d);
        } else if (mood === 'weary_cracked') {
          // Heavy eyelids & under-eye shadows
          p(12, 14, 2, 1, 0x57534e);
          p(18, 14, 2, 1, 0x57534e);
          p(12, 15, 2, 1, 0x1c1917);
          p(18, 15, 2, 1, 0x1c1917);
          p(12, 16, 2, 1, 0x9ca3af);
          p(18, 16, 2, 1, 0x9ca3af);
          p(14, 19, 4, 1, 0x78716c);
        } else if (mood === 'fading_ghost') {
          p(12, 14, 2, 2, 0x334155, 0.8);
          p(18, 14, 2, 2, 0x334155, 0.8);
          p(15, 18, 2, 1, 0x475569, 0.8);
        } else if (mood === 'hollow_smile') {
          // Uncanny blank staring eyes + wide frozen smile
          p(12, 13, 2, 3, 0xffffff);
          p(18, 13, 2, 3, 0xffffff);
          p(13, 14, 1, 1, 0x09090b);
          p(18, 14, 1, 1, 0x09090b);
          p(13, 18, 6, 1, 0xbe123c);
          p(12, 17, 1, 1, 0xbe123c);
          p(19, 17, 1, 1, 0xbe123c);
        } else if (mood === 'sovereign') {
          p(12, 14, 2, 2, 0x0f172a);
          p(18, 14, 2, 2, 0x0f172a);
          p(12, 13, 2, 1, 0x78350f);
          p(18, 13, 2, 1, 0x78350f);
          p(14, 18, 4, 1, 0x9f1239);
        } else if (mood === 'free_traveler') {
          p(12, 14, 2, 2, 0x0f172a);
          p(18, 14, 2, 2, 0x0f172a);
          p(12, 14, 1, 1, 0xffffff);
          p(18, 14, 1, 1, 0xffffff);
          p(14, 18, 4, 1, 0xb45309);
        }

        // Symbolic crimson fracture cracks on cursed/weary/ghost states
        if (mood === 'cursed_shock') {
          p(23, 3, 1, 5, 0xbe123c);
          p(22, 8, 1, 3, 0xf43f5e);
        } else if (mood === 'weary_cracked' || mood === 'fading_ghost') {
          p(23, 3, 1, 6, 0xbe123c);
          p(22, 9, 1, 4, 0xbe123c);
          p(20, 13, 2, 1, 0xf43f5e);
          p(6, 20, 4, 1, 0x9f1239);
          p(9, 21, 1, 5, 0x9f1239);
        }
      });
    }
  }

  private static generatePortraitCracks(scene: Phaser.Scene): void {
    // 64x64 transparent pixel-art fracture overlays (drawn on 2x2 pixel blocks)
    for (const level of [1, 2, 3] as const) {
      this.makeTexture(scene, PORTRAIT_CRACK_TEXTURE_KEY[level], 64, 64, (g) => {
        const px = (gx: number, gy: number, w: number, h: number, color: number, alpha = 1) => {
          g.fillStyle(color, alpha);
          g.fillRect(gx * 2, gy * 2, w * 2, h * 2);
        };

        // Level 1+: hairline crimson-obsidian crack in upper-right frame corner
        px(27, 1, 1, 4, 0x09090b, 0.9);
        px(26, 4, 1, 3, 0x9f1239, 0.9);
        px(24, 7, 2, 1, 0xbe123c, 0.85);
        px(23, 8, 1, 2, 0xf43f5e, 0.75);

        if (level >= 2) {
          // Intersecting crack across lower-left and mid-right edge
          px(25, 6, 4, 1, 0x09090b, 0.88);
          px(21, 9, 2, 1, 0x9f1239, 0.85);
          px(2, 23, 4, 1, 0x09090b, 0.9);
          px(5, 24, 2, 2, 0xbe123c, 0.88);
          px(7, 26, 1, 4, 0x09090b, 0.85);
          px(4, 21, 1, 2, 0xf43f5e, 0.75);
        }

        if (level >= 3) {
          // Heavy spiderweb fracture across frame corners & border
          px(3, 2, 1, 5, 0x09090b, 0.92);
          px(4, 6, 3, 1, 0xbe123c, 0.9);
          px(6, 7, 2, 2, 0x09090b, 0.88);
          px(8, 9, 2, 1, 0xf43f5e, 0.8);

          px(26, 22, 4, 1, 0x09090b, 0.92);
          px(24, 23, 2, 2, 0x9f1239, 0.9);
          px(22, 25, 2, 1, 0xbe123c, 0.85);
          px(23, 26, 1, 4, 0x09090b, 0.9);

          // Darkened crimson vignette rim
          g.lineStyle(2, 0x9f1239, 0.65);
          g.strokeRect(1, 1, 62, 62);
        }
      });
    }
  }

  private static generateGoldenButterfly(scene: Phaser.Scene): void {
    // Frame 0: wings wide open (12x12 crisp pixel art)
    this.makeTexture(scene, 'butterfly_gold_0', 12, 12, (g) => {
      // Dark outline for wings
      g.fillStyle(0x78350f, 1);
      g.fillRect(0, 2, 5, 5);
      g.fillRect(7, 2, 5, 5);
      g.fillRect(1, 7, 4, 4);
      g.fillRect(7, 7, 4, 4);

      // Bright amber-gold upper wings
      g.fillStyle(0xf59e0b, 1);
      g.fillRect(1, 3, 4, 3);
      g.fillRect(7, 3, 4, 3);
      g.fillStyle(0xfef08a, 1);
      g.fillRect(2, 3, 2, 2);
      g.fillRect(8, 3, 2, 2);

      // Lower wings
      g.fillStyle(0xfbbf24, 1);
      g.fillRect(2, 7, 3, 3);
      g.fillRect(7, 7, 3, 3);

      // Body & antennae
      g.fillStyle(0x292524, 1);
      g.fillRect(5, 3, 2, 7);
      g.fillRect(4, 1, 1, 2);
      g.fillRect(7, 1, 1, 2);
    });

    // Frame 1: wings angled upward mid-flap (12x12 crisp pixel art)
    this.makeTexture(scene, 'butterfly_gold_1', 12, 12, (g) => {
      g.fillStyle(0x78350f, 1);
      g.fillRect(2, 1, 3, 6);
      g.fillRect(7, 1, 3, 6);
      g.fillRect(3, 7, 2, 3);
      g.fillRect(7, 7, 2, 3);

      g.fillStyle(0xfbbf24, 1);
      g.fillRect(3, 2, 2, 4);
      g.fillRect(7, 2, 2, 4);
      g.fillStyle(0xfef08a, 1);
      g.fillRect(3, 2, 1, 2);
      g.fillRect(8, 2, 1, 2);

      g.fillStyle(0xf59e0b, 1);
      g.fillRect(3, 7, 2, 2);
      g.fillRect(7, 7, 2, 2);

      // Body & antennae
      g.fillStyle(0x292524, 1);
      g.fillRect(5, 3, 2, 7);
      g.fillRect(4, 1, 1, 2);
      g.fillRect(7, 1, 1, 2);
    });
  }

  private static generateParticles(scene: Phaser.Scene): void {
    this.makeTexture(scene, 'particle_px', 4, 4, (g) => {
      g.fillStyle(0xffffff, 1);
      g.fillRect(0, 0, 4, 4);
    });

    this.makeTexture(scene, 'petal_pink', 6, 6, (g) => {
      g.fillStyle(0xf9a8d4, 1);
      g.fillRect(1, 0, 4, 4);
      g.fillStyle(0xf472b6, 1);
      g.fillRect(2, 2, 3, 3);
      g.fillStyle(0xfdf2f8, 1);
      g.fillRect(1, 1, 2, 1);
    });

    this.makeTexture(scene, 'ash_flake', 6, 6, (g) => {
      g.fillStyle(0x52525b, 1);
      g.fillRect(1, 1, 4, 3);
      g.fillStyle(0x27272a, 1);
      g.fillRect(0, 2, 2, 3);
      g.fillStyle(0xa1a1aa, 1);
      g.fillRect(3, 1, 2, 1);
    });
  }
}
