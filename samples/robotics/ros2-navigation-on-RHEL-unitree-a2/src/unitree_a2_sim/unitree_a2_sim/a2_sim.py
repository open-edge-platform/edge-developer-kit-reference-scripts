#!/usr/bin/env python3
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0
"""Kinematic stand-in for the Unitree A2: same ROS interface, no hardware.

Consumes /api/sport/request (what a2_cmd_vel_node emits) and publishes
/sportmodestate, /lowstate (animated trot) and a 2D /scan from a built-in room.
"""

import json
import math
import time

import numpy as np
import rclpy
from rclpy.node import Node
from sensor_msgs.msg import LaserScan
from unitree_api.msg import Request
from unitree_go.msg import SportModeState
from unitree_hg.msg import LowState

API_DAMP = 1001
API_BALANCESTAND = 1002
API_STOPMOVE = 1003
API_STANDUP = 1004
API_STANDDOWN = 1005
API_RECOVERYSTAND = 1006
API_MOVE = 1008

THIGH_LEN = 0.275
CALF_LEN = 0.275
HIP_X = 0.25944
FOOT_Y = 0.2029  # hip offset + thigh offset
STAND_HEIGHT = 0.40
LIE_HEIGHT = 0.15
LEG_ORDER = ('FR', 'FL', 'RR', 'RL')  # lowstate motor order: hip, thigh, calf per leg
LEG_SIDE = {'FR': -1.0, 'FL': 1.0, 'RR': -1.0, 'RL': 1.0}
LEG_FRONT = {'FR': 1.0, 'FL': 1.0, 'RR': -1.0, 'RL': -1.0}
TROT_PHASE = {'FR': 0.0, 'RL': 0.0, 'FL': 0.5, 'RR': 0.5}

ROBOT_RADIUS = 0.35
LIDAR_OFFSET = (0.03, 0.0)

# Axis-aligned boxes (xmin, ymin, xmax, ymax): outer room, divider with a doorway, clutter.
WORLD = np.array([
    (-5.1, -4.1, 7.1, -3.9),
    (-5.1, 3.9, 7.1, 4.1),
    (-5.1, -4.1, -4.9, 4.1),
    (6.9, -4.1, 7.1, 4.1),
    (2.0, -3.9, 2.2, -1.2),
    (2.0, 1.2, 2.2, 3.9),
    (-3.0, 1.1, -2.2, 1.9),
    (-1.75, -2.25, -1.25, -1.75),
    (4.0, -2.0, 5.0, -1.0),
    (4.2, 1.5, 4.8, 2.5),
])


def leg_ik(x, z):
    """Hip-plane foot position (x fwd, z down<0) -> (thigh, calf) for equal-length links."""
    d = min(max(math.hypot(x, z), 0.12), 2.0 * THIGH_LEN * 0.999)
    calf = -2.0 * math.acos(d / (2.0 * THIGH_LEN))
    alpha = math.atan2(-x, -z)
    return alpha - calf / 2.0, calf


def ray_boxes(ox, oy, angles, boxes, max_range):
    dx = np.cos(angles)[:, None]
    dy = np.sin(angles)[:, None]
    with np.errstate(divide='ignore', invalid='ignore'):
        tx1 = (boxes[:, 0] - ox) / dx
        tx2 = (boxes[:, 2] - ox) / dx
        ty1 = (boxes[:, 1] - oy) / dy
        ty2 = (boxes[:, 3] - oy) / dy
    tmin = np.maximum(np.minimum(tx1, tx2), np.minimum(ty1, ty2))
    tmax = np.minimum(np.maximum(tx1, tx2), np.maximum(ty1, ty2))
    hit = (tmax >= np.maximum(tmin, 0.0)) & np.isfinite(tmin)
    t = np.where(hit & (tmin > 0.0), tmin, np.inf)
    return np.minimum(t.min(axis=1), max_range + 1.0)


def circle_hits(x, y, r):
    cx = np.clip(x, WORLD[:, 0], WORLD[:, 2])
    cy = np.clip(y, WORLD[:, 1], WORLD[:, 3])
    return bool(np.any((cx - x) ** 2 + (cy - y) ** 2 < r * r))


class A2Sim(Node):
    def __init__(self):
        super().__init__('a2_sim')
        self.declare_parameter('scan_rate', 10.0)
        self.declare_parameter('scan_noise', 0.01)
        self.declare_parameter('cmd_timeout', 0.5)

        self.cmd_timeout = self.get_parameter('cmd_timeout').value
        self.scan_noise = self.get_parameter('scan_noise').value
        scan_period = 1.0 / self.get_parameter('scan_rate').value

        self.x = self.y = self.yaw = 0.0
        self.v = np.zeros(3)  # body-frame vx, vy, wz
        self.cmd = np.zeros(3)
        self.last_cmd_time = 0.0
        self.standing = True
        self.height = STAND_HEIGHT
        self.phase = 0.0
        self.prev_q = None
        self.last_tick = time.monotonic()
        self.last_scan = 0.0

        self.create_subscription(Request, '/api/sport/request', self.on_request, 10)
        self.sport_pub = self.create_publisher(SportModeState, '/sportmodestate', 10)
        self.low_pub = self.create_publisher(LowState, '/lowstate', 10)
        self.scan_pub = self.create_publisher(LaserScan, '/scan', 10)
        self.scan_period = scan_period
        self.create_timer(0.02, self.tick)
        self.get_logger().info('A2 simulator running (standing); waiting for /api/sport/request')

    def on_request(self, msg):
        api = msg.header.identity.api_id
        if api == API_MOVE:
            try:
                p = json.loads(msg.parameter)
                self.cmd = np.array([p['x'], p['y'], p['z']], dtype=float)
            except (ValueError, KeyError, TypeError):
                return
            if self.standing:
                self.last_cmd_time = time.monotonic()
        elif api == API_STOPMOVE:
            self.cmd[:] = 0.0
        elif api in (API_STANDUP, API_BALANCESTAND, API_RECOVERYSTAND):
            self.standing = True
        elif api in (API_STANDDOWN, API_DAMP):
            self.standing = False
            self.cmd[:] = 0.0

    def step_dynamics(self, dt):
        if time.monotonic() - self.last_cmd_time > self.cmd_timeout:
            self.cmd[:] = 0.0
        target = self.cmd * (1.0 if self.standing else 0.0)
        target[:2] = np.clip(target[:2], [-0.8, -0.5], [1.0, 0.5])
        target[2] = np.clip(target[2], -1.5, 1.5)

        limit = np.array([2.0, 2.0, 4.0]) * dt
        self.v += np.clip(target - self.v, -limit, limit)

        c, s = math.cos(self.yaw), math.sin(self.yaw)
        wx = c * self.v[0] - s * self.v[1]
        wy = s * self.v[0] + c * self.v[1]
        nx, ny = self.x + wx * dt, self.y + wy * dt
        if not circle_hits(nx, ny, ROBOT_RADIUS):
            self.x, self.y = nx, ny
        elif not circle_hits(nx, self.y, ROBOT_RADIUS):
            self.x = nx
        elif not circle_hits(self.x, ny, ROBOT_RADIUS):
            self.y = ny
        else:
            self.v[:2] = 0.0
        self.yaw = math.atan2(math.sin(self.yaw + self.v[2] * dt),
                              math.cos(self.yaw + self.v[2] * dt))

        goal_h = STAND_HEIGHT if self.standing else LIE_HEIGHT
        self.height += float(np.clip(goal_h - self.height, -0.3 * dt, 0.3 * dt))

    def gait(self, dt):
        """Return per-leg (hip, thigh, calf), foot position in body frame, stance flags."""
        speed = math.hypot(self.v[0], self.v[1]) + 0.3 * abs(self.v[2])
        moving = speed > 0.03
        if moving:
            self.phase = (self.phase + 2.5 * dt) % 1.0
        lift_scale = min(1.0, speed / 0.15)
        height = self.height

        q, feet, stance = [], [], []
        for leg in LEG_ORDER:
            hx = HIP_X * LEG_FRONT[leg]
            hy = FOOT_Y * LEG_SIDE[leg]
            # Body-frame velocity of the hip; stance foot moves opposite to it.
            lvx = self.v[0] - self.v[2] * hy
            lvy = self.v[1] + self.v[2] * hx
            ph = (self.phase + TROT_PHASE[leg]) % 1.0
            half_step = 0.5 * 0.5 / 2.5  # stance time * v / 2
            ax = float(np.clip(lvx * half_step, -0.12, 0.12))
            ay = float(np.clip(lvy * half_step, -0.06, 0.06))
            if ph < 0.5:
                u = ph / 0.5
                k, lift = 1.0 - 2.0 * u, 0.0
            else:
                u = (ph - 0.5) / 0.5
                k, lift = -1.0 + 2.0 * u, 0.08 * math.sin(math.pi * u) * lift_scale
            if not moving:
                k, lift = 0.0, 0.0
            fx, fy = ax * k, ay * k
            z = -(height - lift)
            thigh, calf = leg_ik(fx, z)
            hip = math.atan2(fy, -z) if height > 0.0 else 0.0
            q += [hip, thigh, calf]
            feet += [hx + fx, hy + fy, z]
            stance.append(ph < 0.5 or not moving)
        return q, feet, stance

    def tick(self):
        now = time.monotonic()
        dt = min(now - self.last_tick, 0.1)
        self.last_tick = now
        if dt <= 0.0:
            return
        self.step_dynamics(dt)
        q, feet, stance = self.gait(dt)
        stamp = self.get_clock().now().to_msg()

        qw, qz = math.cos(self.yaw / 2.0), math.sin(self.yaw / 2.0)
        c, s = math.cos(self.yaw), math.sin(self.yaw)
        sport = SportModeState()
        sport.stamp.sec = stamp.sec
        sport.stamp.nanosec = stamp.nanosec
        sport.imu_state.quaternion = [qw, 0.0, 0.0, qz]
        sport.imu_state.gyroscope = [0.0, 0.0, float(self.v[2])]
        sport.imu_state.accelerometer = [0.0, 0.0, 9.81]
        sport.imu_state.rpy = [0.0, 0.0, float(self.yaw)]
        sport.mode = 1 if self.standing else 0
        sport.gait_type = 1 if np.any(np.abs(self.v) > 0.03) else 0
        sport.position = [float(self.x), float(self.y), float(self.height)]
        sport.body_height = float(self.height)
        sport.velocity = [float(c * self.v[0] - s * self.v[1]),
                          float(s * self.v[0] + c * self.v[1]), 0.0]
        sport.yaw_speed = float(self.v[2])
        sport.foot_force = [100 if st else 0 for st in stance]
        sport.foot_position_body = [float(f) for f in feet]
        self.sport_pub.publish(sport)

        low = LowState()
        low.imu_state.quaternion = sport.imu_state.quaternion
        low.imu_state.gyroscope = sport.imu_state.gyroscope
        low.imu_state.accelerometer = sport.imu_state.accelerometer
        low.imu_state.rpy = sport.imu_state.rpy
        qa = np.array(q)
        dq = (qa - self.prev_q) / dt if self.prev_q is not None else np.zeros(12)
        self.prev_q = qa
        for i in range(12):
            low.motor_state[i].q = float(qa[i])
            low.motor_state[i].dq = float(dq[i])
        self.low_pub.publish(low)

        if now - self.last_scan >= self.scan_period:
            self.last_scan = now
            self.publish_scan(stamp)

    def publish_scan(self, stamp):
        n = 360
        c, s = math.cos(self.yaw), math.sin(self.yaw)
        ox = self.x + c * LIDAR_OFFSET[0] - s * LIDAR_OFFSET[1]
        oy = self.y + s * LIDAR_OFFSET[0] + c * LIDAR_OFFSET[1]
        angle_min = -math.pi
        inc = 2.0 * math.pi / n
        rel = angle_min + inc * np.arange(n)
        ranges = ray_boxes(ox, oy, rel + self.yaw, WORLD, 12.0)
        ranges = ranges + np.random.normal(0.0, self.scan_noise, n)

        scan = LaserScan()
        scan.header.stamp = stamp
        scan.header.frame_id = 'velodyne'
        scan.angle_min = angle_min
        scan.angle_max = angle_min + inc * (n - 1)
        scan.angle_increment = inc
        scan.time_increment = 0.0
        scan.scan_time = self.scan_period
        scan.range_min = 0.2
        scan.range_max = 12.0
        scan.ranges = [float(r) if 0.2 <= r <= 12.0 else float('inf') for r in ranges]
        self.scan_pub.publish(scan)


def main(args=None):
    rclpy.init(args=args)
    node = A2Sim()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()


if __name__ == '__main__':
    main()
