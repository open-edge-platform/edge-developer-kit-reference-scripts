# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Hardware-free A2: simulator node + the real bridges/control stack (no lidar drivers)."""

from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.conditions import IfCondition
from launch.substitutions import Command, LaunchConfiguration, PathJoinSubstitution
from launch_ros.actions import Node
from launch_ros.parameter_descriptions import ParameterValue
from launch_ros.substitutions import FindPackageShare


def generate_launch_description() -> LaunchDescription:
    pkg_share = FindPackageShare('unitree_a2_ros2')  # URDF and RViz config live here
    urdf_file = PathJoinSubstitution([pkg_share, 'model', 'urdf', 'unitree_a2.urdf'])

    declare_rviz = DeclareLaunchArgument('rviz', default_value='true')
    declare_rviz_config = DeclareLaunchArgument(
        'rviz_config_file',
        default_value=PathJoinSubstitution([pkg_share, 'rviz', 'a2_walk.rviz']),
    )

    sim = Node(package='unitree_a2_sim', executable='a2_sim', output='screen')

    rsp = Node(
        package='robot_state_publisher',
        executable='robot_state_publisher',
        output='screen',
        parameters=[{'robot_description': ParameterValue(Command(['cat ', urdf_file]), value_type=str)}],
    )

    lowstate_bridge = Node(
        package='unitree_a2_ros2',
        executable='joint_state_bridge',
        output='screen',
        parameters=[{
            'input_mode': 'lowstate',
            'input_lowstate_topic': '/lowstate',
            'output_joint_topic': '/joint_states',
            'lowstate_msg_type': 'unitree_hg.msg',
            'use_tau_est': True,
        }],
    )

    a2_cmd_vel = Node(package='unitree_a2_control', executable='a2_cmd_vel_node', output='screen')

    odom_bridge = Node(
        package='unitree_a2_ros2',
        executable='sportstate_odom_bridge',
        output='screen',
        parameters=[{
            'input_sportstate_topic': '/sportmodestate',
            'sportstate_msg_module': 'unitree_go.msg',
            'output_odom_topic': '/odom',
            'output_imu_topic': '/imu/data',
            'odom_frame': 'odom',
            'base_frame': 'base_link',
            'imu_frame': 'imu_link',
        }],
    )

    imu_tf = Node(
        package='tf2_ros',
        executable='static_transform_publisher',
        arguments=['--frame-id', 'base_link', '--child-frame-id', 'imu_link'],
    )
    # Matches the transform in robot.launch.py so /scan lines up with the real setup.
    lidar_tf = Node(
        package='tf2_ros',
        executable='static_transform_publisher',
        arguments=['--x', '0.03', '--z', '0.20', '--frame-id', 'base_link',
                   '--child-frame-id', 'velodyne'],
    )

    rviz = Node(
        package='rviz2',
        executable='rviz2',
        output='screen',
        arguments=['-d', LaunchConfiguration('rviz_config_file')],
        condition=IfCondition(LaunchConfiguration('rviz')),
    )

    return LaunchDescription([
        declare_rviz, declare_rviz_config,
        sim, rsp, lowstate_bridge, a2_cmd_vel, odom_bridge, imu_tf, lidar_tf, rviz,
    ])
