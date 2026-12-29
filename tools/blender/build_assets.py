"""Builds TubeTrack Kart's original game assets and exports them as GLB.

Run with Blender:      blender -b -P tools/blender/build_assets.py
or with the bpy wheel: python tools/blender/build_assets.py [name ...]

Output: public/models/{kart,coin,gem,item_box,cone,barrier,barrel,boost_pad,ramp,rocket}.glb
Units are metres, +Y up in glTF (Blender Z-up is converted by the exporter). Everything faces -Z in
three.js, which is +Y here. Nodes the game animates: WheelFL/FR/RL/RR, Head, SteeringWheel.
Materials whose name contains "Body" or "Helmet" are recoloured for the rival karts.
"""

import math
import os
import sys

import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "public", "models")


# ───────────────────────────── helpers ─────────────────────────────


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(hex_color):
    """'#rrggbb' → linear RGB, which is what Blender materials expect."""
    out = []
    for i in (1, 3, 5):
        c = int(hex_color[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def material(name, color, metallic=0.0, roughness=0.5, glow=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    rgb = srgb(color)
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if glow:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = glow
    return mat


def finish(obj, name, mat, bevel=0.0, segments=3, smooth=True):
    obj.name = name
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(35)
        mod.harden_normals = False
    if smooth:
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    return obj


def box(name, size, location, mat, bevel=0.0, rotation=(0, 0, 0), taper=None, segments=3):
    """Box; taper=(sx, sy) scales its top face."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if taper:
        for v in obj.data.vertices:
            if v.co.z > 0:
                v.co.x *= taper[0]
                v.co.y *= taper[1]
    return finish(obj, name, mat, bevel, segments)


def cylinder(name, radius, depth, location, mat, rotation=(0, 0, 0), vertices=28, bevel=0.0, top=None):
    if top is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius, radius2=top, depth=depth, location=location, rotation=rotation)
    return finish(bpy.context.active_object, name, mat, bevel, 2)


def ball(name, radius, location, mat, scale=(1, 1, 1), segments=28, rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=radius, location=location)
    obj = bpy.context.active_object
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, name, mat)


def torus(name, major, minor, location, mat, rotation=(0, 0, 0), segments=32, ring=10):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=segments, minor_segments=ring, location=location, rotation=rotation)
    return finish(bpy.context.active_object, name, mat)


def mesh(name, vertices, faces, mat, bevel=0.0, smooth=True, location=(0, 0, 0)):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    return finish(obj, name, mat, bevel, 2, smooth)


def loft(name, sections, mat, sides=20, power=2.6, bevel=0.0):
    """Body panel through super-ellipse sections: (y, half width, z bottom, z top)."""
    verts, faces = [], []
    for y, hw, z0, z1 in sections:
        for i in range(sides):
            a = 2 * math.pi * i / sides
            c, s = math.cos(a), math.sin(a)
            x = hw * math.copysign(abs(c) ** (2 / power), c)
            z = (z0 + z1) / 2 + (z1 - z0) / 2 * math.copysign(abs(s) ** (2 / power), s)
            verts.append((x, y, z))
    n = len(sections)
    for r in range(n - 1):
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((r * sides + i, (r + 1) * sides + i, (r + 1) * sides + j, r * sides + j))
    faces.append(tuple(range(sides)))
    faces.append(tuple(reversed([(n - 1) * sides + i for i in range(sides)])))
    obj = mesh(name, verts, faces, mat, bevel)
    # Consistent outward normals whatever the section order was.
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return obj


def group(name, children, location=(0, 0, 0)):
    """Empty at `location` with the children under it, their world placement kept."""
    bpy.ops.object.empty_add(type="PLAIN_AXES", location=location)
    root = bpy.context.active_object
    root.name = name
    bpy.context.view_layer.update()
    for obj in children:
        world = obj.matrix_world.copy()
        obj.parent = root
        obj.matrix_parent_inverse = root.matrix_world.inverted()
        obj.matrix_world = world
    return root


def export(filename):
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_yup=True)
    print("exported", filename, os.path.getsize(path) // 1024, "KB")


# ───────────────────────────── kart ─────────────────────────────


def wheel(name, x, y, radius, width, tyre, rim, hub):
    turn = (0, math.pi / 2, 0)
    side = 1 if x > 0 else -1
    parts = [
        cylinder(name + "Tyre", radius, width, (x, y, radius), tyre, turn, 32, bevel=0.045),
        cylinder(name + "Rim", radius * 0.62, width * 1.03, (x, y, radius), rim, turn, 24, bevel=0.012),
        cylinder(name + "Cap", radius * 0.2, width * 1.14, (x, y, radius), hub, turn, 16, bevel=0.01),
    ]
    for k in range(5):
        a = 2 * math.pi * k / 5
        parts.append(box(f"{name}Spoke{k}", (0.02, 0.05, radius * 0.4), (x + side * width * 0.52, y + math.sin(a) * radius * 0.38, radius + math.cos(a) * radius * 0.38), hub, 0.008, rotation=(-a, 0, 0)))
    for k in range(14):  # tread blocks, so the turning can be seen
        a = 2 * math.pi * k / 14
        parts.append(box(f"{name}Tread{k}", (width * 0.72, 0.045, 0.02), (x, y + math.sin(a) * radius * 0.995, radius + math.cos(a) * radius * 0.995), tyre, 0.0, rotation=(-a, 0, 0)))
    return group(name, parts, (x, y, radius))


def build_kart():
    reset_scene()
    body = material("KartBody", "#ff2f4b", metallic=0.15, roughness=0.22)
    white = material("KartWhite", "#f6f7fb", roughness=0.3)
    dark = material("KartFrame", "#1b1e28", metallic=0.3, roughness=0.55)
    steel = material("KartSteel", "#c9d0db", metallic=0.9, roughness=0.25)
    yellow = material("KartAccent", "#ffc821", roughness=0.35)
    tyre = material("Tyre", "#16171b", roughness=0.92)
    lamp = material("Lamp", "#fff3c4", glow=1.6)
    tail = material("TailLamp", "#ff2418", glow=1.3)
    suit = material("Suit", "#2a3a68", roughness=0.75)
    glove = material("Glove", "#f6f7fb", roughness=0.7)
    helmet = material("Helmet", "#ffd02e", metallic=0.1, roughness=0.18)
    visor = material("Visor", "#0b1a2e", metallic=0.6, roughness=0.06)
    eye = material("Eye", "#7ff0ff", glow=1.8)
    scarf = material("Scarf", "#ff2f4b", roughness=0.8)

    parts = []
    # Floor and frame.
    parts.append(box("Floor", (0.84, 1.42, 0.06), (0, 0.0, 0.13), dark, 0.025))
    for x in (-0.47, 0.47):
        parts.append(cylinder("Rail", 0.032, 0.72, (x, 0.0, 0.17), steel, (math.pi / 2, 0, 0), 12))
    # Nose: a long rounded shell that rises towards the driver.
    parts.append(loft("BodyNose", [(0.93, 0.13, 0.15, 0.24), (0.86, 0.25, 0.12, 0.31), (0.66, 0.31, 0.12, 0.40), (0.40, 0.33, 0.13, 0.48), (0.20, 0.31, 0.14, 0.50), (0.14, 0.27, 0.16, 0.46)], body))
    parts.append(loft("NoseStripe", [(0.90, 0.045, 0.20, 0.285), (0.66, 0.085, 0.30, 0.412), (0.40, 0.095, 0.38, 0.492), (0.21, 0.09, 0.42, 0.508)], white, 12, 3.2))
    # Front bumper and lamps.
    parts.append(box("Bumper", (0.98, 0.10, 0.09), (0, 0.93, 0.15), white, 0.04))
    parts.append(box("BumperLip", (0.70, 0.05, 0.04), (0, 0.985, 0.11), yellow, 0.018))
    for x in (-0.2, 0.2):
        parts.append(ball("Headlamp", 0.062, (x, 0.865, 0.29), lamp, (1, 0.7, 1), 16, 10))
    # Side pods with intakes.
    for x in (-0.485, 0.485):
        s = 1 if x > 0 else -1
        parts.append(loft("BodyPod", [(0.30, 0.055, 0.14, 0.24), (0.20, 0.115, 0.12, 0.35), (-0.12, 0.135, 0.12, 0.39), (-0.30, 0.11, 0.13, 0.36), (-0.36, 0.06, 0.16, 0.30)], body, 16))
        parts[-1].location.x = x
        parts.append(box("PodStripe", (0.035, 0.36, 0.05), (x + s * 0.112, -0.04, 0.27), white, 0.014))
    # Seat, engine, exhausts.
    parts.append(box("Seat", (0.46, 0.13, 0.42), (0, -0.36, 0.40), dark, 0.055, rotation=(math.radians(14), 0, 0), taper=(0.82, 1)))
    parts.append(box("SeatBase", (0.44, 0.34, 0.10), (0, -0.18, 0.21), dark, 0.04))
    parts.append(box("Engine", (0.44, 0.30, 0.24), (0, -0.60, 0.29), steel, 0.04))
    for k in range(4):
        parts.append(box("EngineFin", (0.40, 0.022, 0.27), (0, -0.50 - k * 0.062, 0.31), dark, 0.006))
    for x in (-0.24, 0.24):
        parts.append(cylinder("Exhaust", 0.062, 0.34, (x, -0.78, 0.36), steel, (math.radians(80), 0, 0), 18, bevel=0.012))
        parts.append(cylinder("ExhaustMouth", 0.045, 0.02, (x, -0.952, 0.332), dark, (math.radians(80), 0, 0), 18))
    # Rear bumper, tail lamps, wing.
    parts.append(box("RearBumper", (0.90, 0.08, 0.10), (0, -0.86, 0.19), white, 0.035))
    for x in (-0.36, 0.36):
        parts.append(box("Tail", (0.13, 0.03, 0.05), (x, -0.905, 0.20), tail, 0.012))
    for x in (-0.33, 0.33):
        parts.append(box("WingPost", (0.035, 0.09, 0.30), (x, -0.72, 0.53), dark, 0.01, rotation=(math.radians(-16), 0, 0)))
    parts.append(box("BodyWing", (1.02, 0.24, 0.045), (0, -0.78, 0.68), body, 0.02, rotation=(math.radians(-9), 0, 0)))
    for x in (-0.52, 0.52):
        parts.append(box("WingEnd", (0.03, 0.27, 0.15), (x, -0.78, 0.68), white, 0.012))
    # Driver: a small robot with a big round helmet and two ear lamps.
    parts.append(loft("Torso", [(-0.30, 0.10, 0.28, 0.58), (-0.24, 0.17, 0.25, 0.64), (-0.12, 0.185, 0.25, 0.64), (-0.04, 0.13, 0.28, 0.58)], suit, 16, 2.3))
    for x in (-1, 1):
        parts.append(cylinder("Arm", 0.052, 0.33, (x * 0.20, 0.03, 0.50), suit, (math.radians(76), 0, math.radians(x * 14)), 14, top=0.045))
        parts.append(ball("Hand", 0.062, (x * 0.145, 0.18, 0.525), glove, segments=14, rings=10))
        parts.append(cylinder("Leg", 0.066, 0.42, (x * 0.11, 0.05, 0.27), suit, (math.radians(84), 0, math.radians(x * -4)), 14, top=0.055))
    parts.append(torus("Scarf", 0.105, 0.045, (0, -0.16, 0.645), scarf, segments=20, ring=10))
    parts.append(box("ScarfTail", (0.10, 0.20, 0.03), (0.05, -0.33, 0.655), scarf, 0.012, rotation=(math.radians(12), 0, math.radians(-14))))
    head = [ball("HelmetShell", 0.185, (0, -0.14, 0.80), helmet, (1.06, 1.04, 0.95), 32, 20)]
    head.append(ball("VisorGlass", 0.155, (0, -0.052, 0.80), visor, (1.05, 0.72, 0.66), 28, 16))
    for x in (-0.062, 0.062):
        head.append(ball("EyeLamp", 0.026, (x, 0.054, 0.807), eye, (0.85, 0.5, 1.3), 12, 8))
    for x in (-1, 1):
        head.append(cylinder("Ear", 0.055, 0.05, (x * 0.20, -0.14, 0.80), dark, (0, math.pi / 2, 0), 18, bevel=0.012))
        head.append(cylinder("Antenna", 0.011, 0.13, (x * 0.218, -0.16, 0.885), steel, (math.radians(-14), 0, 0), 8))
        head.append(ball("AntennaTip", 0.026, (x * 0.218, -0.176, 0.955), eye, segments=12, rings=8))
    head.append(box("HelmetStripe", (0.06, 0.30, 0.02), (0, -0.16, 0.972), scarf, 0.008))
    parts.append(group("Head", head, (0, -0.14, 0.68)))
    steering = [torus("SteeringRing", 0.125, 0.018, (0, 0.20, 0.54), dark, (math.radians(62), 0, 0), 24, 8), cylinder("SteeringHub", 0.03, 0.05, (0, 0.20, 0.54), yellow, (math.radians(62), 0, 0), 14)]
    parts.append(group("SteeringWheel", steering, (0, 0.20, 0.54)))
    parts.append(cylinder("SteeringColumn", 0.018, 0.22, (0, 0.28, 0.47), dark, (math.radians(62), 0, 0), 10))
    # Wheels; axles.
    parts.append(cylinder("AxleF", 0.026, 0.98, (0, 0.56, 0.19), steel, (0, math.pi / 2, 0), 12))
    parts.append(cylinder("AxleR", 0.032, 1.0, (0, -0.56, 0.22), steel, (0, math.pi / 2, 0), 12))
    for name, x, y, r, w in (("WheelFL", -0.52, 0.56, 0.19, 0.19), ("WheelFR", 0.52, 0.56, 0.19, 0.19), ("WheelRL", -0.55, -0.56, 0.225, 0.26), ("WheelRR", 0.55, -0.56, 0.225, 0.26)):
        parts.append(wheel(name, x, y, r, w, tyre, yellow, steel))
    group("Kart", parts)
    export("kart.glb")


# ───────────────────────────── things on the track ─────────────────────────────


def build_coin():
    reset_scene()
    gold = material("CoinGold", "#ffd43a", metallic=0.55, roughness=0.25, glow=0.35)
    deep = material("CoinDeep", "#ffab00", metallic=0.4, roughness=0.35, glow=0.35)
    face = (math.pi / 2, 0, 0)
    parts = [cylinder("Disc", 0.27, 0.05, (0, 0, 0), deep, face, 36), torus("Rim", 0.27, 0.036, (0, 0, 0), gold, face, 36, 10)]
    # A kart-track arrow on both faces.
    arrow = [(-0.12, 0.02), (0, 0.15), (0.12, 0.02), (0.12, -0.08), (0, 0.05), (-0.12, -0.08)]
    for sign in (1, -1):
        verts = [(x, sign * d, z) for d in (0.022, 0.042) for x, z in arrow]
        n = len(arrow)
        faces = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        parts.append(mesh("Arrow", verts, faces, gold, 0.006))
        verts2 = [(x, y, z - 0.1) for x, y, z in verts]
        parts.append(mesh("Arrow2", verts2, faces, gold, 0.006))
    group("Coin", parts)
    export("coin.glb")


def build_gem():
    reset_scene()
    skin = material("Gem", "#c04bff", metallic=0.1, roughness=0.08, glow=0.55)
    light = material("GemLight", "#f0b8ff", metallic=0.1, roughness=0.05, glow=0.8)
    n = 8
    ring = lambda r, z, off=0.0: [(r * math.cos(2 * math.pi * (i + off) / n), r * math.sin(2 * math.pi * (i + off) / n), z) for i in range(n)]
    verts = ring(0.17, 0.20) + ring(0.30, 0.09, 0.5) + [(0, 0, -0.30)]
    top = [tuple(range(n))]
    sides = []
    for i in range(n):
        j = (i + 1) % n
        sides += [(i, n + i, j), (j, n + i, n + j)]
        sides.append((n + i, 2 * n, n + j))
    a = mesh("GemBody", verts, sides, skin, smooth=False)
    b = mesh("GemTable", verts[:n], top, light, smooth=False)
    group("Gem", [a, b])
    export("gem.glb")


def build_item_box():
    reset_scene()
    glass = material("BoxGlass", "#37a2ff", roughness=0.08, glow=0.35)
    frame = material("BoxFrame", "#ffffff", metallic=0.3, roughness=0.2, glow=0.35)
    mark = material("BoxMark", "#ffe04a", glow=1.1)
    parts = [box("Glass", (0.60, 0.60, 0.60), (0, 0, 0), glass, 0.05)]
    for a in (-0.3, 0.3):
        for b in (-0.3, 0.3):
            parts.append(box("EdgeZ", (0.055, 0.055, 0.66), (a, b, 0), frame, 0.018))
            parts.append(box("EdgeY", (0.055, 0.66, 0.055), (a, 0, b), frame, 0.018))
            parts.append(box("EdgeX", (0.66, 0.055, 0.055), (0, a, b), frame, 0.018))
    # A question mark on the four upright faces.
    for k in range(4):
        r = k * math.pi / 2
        bpy.ops.object.text_add(location=(0.31 * math.sin(r), -0.31 * math.cos(r), 0), rotation=(math.pi / 2, 0, r))
        t = bpy.context.active_object
        t.data.body = "?"
        t.data.align_x = "CENTER"
        t.data.align_y = "CENTER"
        t.data.size = 0.62
        t.data.extrude = 0.012
        t.data.offset = 0.014
        t.data.resolution_u = 4
        bpy.ops.object.convert(target="MESH")
        parts.append(finish(bpy.context.active_object, "Mark", mark))
    group("ItemBox", parts)
    export("item_box.glb")


def build_cone():
    reset_scene()
    orange = material("ConeOrange", "#ff5a14", roughness=0.45, glow=0.12)
    white = material("ConeWhite", "#ffffff", roughness=0.35, glow=0.15)
    base = material("ConeBase", "#25262d", roughness=0.8)
    parts = [box("Base", (0.44, 0.44, 0.05), (0, 0, 0.025), base, 0.02)]
    r = lambda z: 0.165 - 0.135 * (z - 0.05) / 0.63  # radius of the cone at height z
    for z0, z1, mat in ((0.05, 0.22, orange), (0.22, 0.34, white), (0.34, 0.46, orange), (0.46, 0.55, white), (0.55, 0.68, orange)):
        parts.append(cylinder("Ring", r(z0), z1 - z0, (0, 0, (z0 + z1) / 2), mat, (0, 0, 0), 24, top=r(z1)))
    group("Cone", parts)
    export("cone.glb")


def build_barrier():
    reset_scene()
    red = material("BarrierRed", "#e8202c", roughness=0.4, glow=0.12)
    white = material("BarrierWhite", "#fafafa", roughness=0.4, glow=0.12)
    leg = material("BarrierLeg", "#30323c", metallic=0.3, roughness=0.6)
    lamp = material("BarrierLamp", "#ffb000", glow=1.8)
    parts = []
    for z in (0.62, 0.34):
        for k in range(6):
            x = -0.625 + 0.25 * k
            verts = [(x - 0.125 + s, y, z + dz) for y in (-0.03, 0.03) for s, dz in ((0.05, -0.1), (0.30, -0.1), (0.20, 0.1), (-0.05, 0.1))]
            verts = [(max(-0.75, min(0.75, a)), b, c) for a, b, c in verts]
            faces = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
            parts.append(mesh("Plank", verts, faces, red if k % 2 else white, smooth=False))
    for x in (-0.6, 0.6):
        parts.append(box("Leg", (0.06, 0.06, 0.78), (x, 0.0, 0.39), leg, 0.012))
        parts.append(box("Foot", (0.08, 0.52, 0.05), (x, 0, 0.025), leg, 0.015))
        parts.append(ball("Lamp", 0.075, (x, 0, 0.82), lamp, segments=16, rings=10))
    group("Barrier", parts)
    export("barrier.glb")


def build_barrel():
    reset_scene()
    orange = material("BarrelOrange", "#ff6a10", roughness=0.4, glow=0.1)
    white = material("BarrelWhite", "#ffffff", roughness=0.35, glow=0.12)
    dark = material("BarrelDark", "#25262d", roughness=0.8)
    parts = [cylinder("Foot", 0.36, 0.07, (0, 0, 0.035), dark, vertices=32, bevel=0.02)]
    for k, mat in enumerate((orange, white, orange, white, orange)):
        r = 0.31 - 0.012 * k
        parts.append(cylinder("Hoop", r, 0.17, (0, 0, 0.155 + 0.17 * k), mat, vertices=32, bevel=0.018, top=r - 0.012))
    parts.append(cylinder("Lid", 0.20, 0.06, (0, 0, 0.95), dark, vertices=28, bevel=0.02))
    group("Barrel", parts)
    export("barrel.glb")


def chevron(name, y, width, length, z, mat, thickness=0.012):
    w, l = width / 2, length
    pts = [(-w, y), (0, y + l), (w, y), (w, y - l * 0.55), (0, y + l * 0.45), (-w, y - l * 0.55)]
    n = len(pts)
    verts = [(px, py, z + d) for d in (0, thickness) for px, py in pts]
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return mesh(name, verts, faces, mat, smooth=False)


def build_boost_pad():
    reset_scene()
    plate = material("PadPlate", "#12214d", metallic=0.3, roughness=0.35)
    rim = material("PadRim", "#35c8ff", glow=1.2)
    arrow = material("PadArrow", "#ffd21f", glow=1.8)
    parts = [box("Plate", (1.7, 2.2, 0.035), (0, 0, 0.0175), plate, 0.015)]
    for x in (-0.84, 0.84):
        parts.append(box("RimX", (0.07, 2.2, 0.07), (x, 0, 0.035), rim, 0.02))
    for k in range(3):
        parts.append(chevron("Arrow", -0.72 + 0.66 * k, 1.2, 0.42, 0.036, arrow))
    group("BoostPad", parts)
    export("boost_pad.glb")


def build_ramp():
    reset_scene()
    deck = material("RampDeck", "#2432a8", metallic=0.2, roughness=0.35)
    side = material("RampSide", "#ffffff", roughness=0.4)
    arrow = material("RampArrow", "#ff4fd8", glow=1.6)
    w, l, h = 1.05, 1.1, 0.55
    verts = [(-w, -l, 0), (w, -l, 0), (w, l, 0), (-w, l, 0), (-w, l, h), (w, l, h)]
    faces = [(0, 3, 2, 1), (0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5)]
    parts = [mesh("Deck", verts, faces, deck, 0.02)]
    slope = math.atan2(h, 2 * l)
    for x in (-w, w):
        parts.append(box("Edge", (0.09, 2.27, 0.09), (x, 0, h / 2 + 0.03), side, 0.02, rotation=(slope, 0, 0)))
    for k in range(3):
        c = chevron("Arrow", 0, 1.3, 0.36, 0, arrow, 0.02)
        y = -0.72 + 0.62 * k
        c.location = (0, y, (y + l) / (2 * l) * h + 0.008)
        c.rotation_euler = (slope, 0, 0)
        parts.append(c)
    group("Ramp", parts)
    export("ramp.glb")


def build_rocket():
    reset_scene()
    skin = material("RocketSkin", "#f7f8fb", roughness=0.3)
    red = material("RocketRed", "#ff2f4b", roughness=0.3, glow=0.2)
    glass = material("RocketGlass", "#38c6ff", roughness=0.1, glow=0.8)
    along = (-math.pi / 2, 0, 0)
    parts = [cylinder("Tube", 0.13, 0.55, (0, 0, 0), skin, along, 24, bevel=0.02), cylinder("Nose", 0.13, 0.26, (0, 0.40, 0), red, along, 24, top=0.01), cylinder("Nozzle", 0.08, 0.1, (0, -0.32, 0), red, along, 20, top=0.11), ball("Port", 0.06, (0, 0.08, 0.11), glass, segments=14, rings=10)]
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4
        parts.append(box("Fin", (0.03, 0.2, 0.16), (0.17 * math.sin(a), -0.2, 0.17 * math.cos(a)), red, 0.01, rotation=(0, a, 0)))
    group("Rocket", parts)
    export("rocket.glb")


BUILDERS = {
    "kart": build_kart, "coin": build_coin, "gem": build_gem, "item_box": build_item_box, "cone": build_cone,
    "barrier": build_barrier, "barrel": build_barrel, "boost_pad": build_boost_pad, "ramp": build_ramp, "rocket": build_rocket,
}

if __name__ == "__main__":
    wanted = [a for a in sys.argv[1:] if a in BUILDERS] or list(BUILDERS)
    for key in wanted:
        BUILDERS[key]()
    print("done")
    sys.stdout.flush()
