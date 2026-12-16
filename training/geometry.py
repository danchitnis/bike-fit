import math

parts = {
    "knee": [3, 4, 5],
    "hip": [0, 3, 4],
    "shoulder": [3, 0, 1],
    "elbow": [0, 1, 2],
    "torso": [0, 3],
    "ankle": [4, 5, 6],
}


def angles(pts):
    result = {}
    for key, indices in parts.items():
        if any(pts[i] is None for i in indices):
            continue
        a, b = pts[indices[0]], pts[indices[1]]
        theta = math.atan2(a[1] - b[1], a[0] - b[0])
        if key == "torso":
            value = math.degrees(math.atan2(abs(b[1] - a[1]), abs(b[0] - a[0])))
        else:
            c = pts[indices[2]]
            value = math.degrees(
                math.acos(math.cos(theta - math.atan2(c[1] - b[1], c[0] - b[0])))
            )
        result[key] = 180 - value if key in ("knee", "elbow") else value
    return result
