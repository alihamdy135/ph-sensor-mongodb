"""Portable PH-Sensor inference. No scientific Python libraries required."""
import math
import struct

FEATURES = ["ph", "ec_us_cm_25c", "temperature_c", "rgb_r", "rgb_g", "rgb_b"]
UNKNOWN = "__unknown__"


def feature_vector(sensors):
    return [sensors["ph"], sensors["ec25"], sensors["tempC"], *sensors["rgb"]]


def float32(value):
    return struct.unpack("f", struct.pack("f", value))[0]


def forest_scores(model, features):
    # scikit-learn tree traversal casts feature values to float32.
    values = [float32(value) for value in features]
    scores = [0.0] * len(model["classes"])
    for tree in model["trees"]:
        node = 0
        while tree["left"][node] != -1:
            feature = tree["feature"][node]
            branch = "left" if values[feature] <= tree["threshold"][node] else "right"
            node = tree[branch][node]
        for index, probability in enumerate(tree["leaves"][str(node)]):
            scores[index] += probability
    return [score / len(model["trees"]) for score in scores]


def predict(model, features):
    if len(features) != len(FEATURES) or any(not math.isfinite(value) for value in features):
        return UNKNOWN, None, "Invalid features"
    if any(not low <= value <= high for value, (low, high) in zip(features, model["bounds"])):
        return UNKNOWN, None, "Outside training range"
    scores = forest_scores(model, features)
    best = max(range(len(scores)), key=scores.__getitem__)
    if scores[best] < model["threshold"]:
        return UNKNOWN, scores[best], "Low model score"
    return model["classes"][best], scores[best], "Known-panel match"
