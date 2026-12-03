# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""SLAM + Nav2 demo on the simulated A2 (no hardware, no lidar driver)."""

from launch import LaunchDescription
from launch.actions import IncludeLaunchDescription, TimerAction
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch.substitutions import PathJoinSubstitution
from launch_ros.actions import Node
from launch_ros.substitutions import FindPackageShare


def generate_launch_description() -> LaunchDescription:
    nav_share = FindPackageShare('unitree_a2_nav')

    sim_launch = IncludeLaunchDescription(
        PythonLaunchDescriptionSource(
            PathJoinSubstitution([FindPackageShare('unitree_a2_sim'), 'launch', 'sim.launch.py'])
        ),
        launch_arguments={'rviz': 'false'}.items(),
    )

    slam_launch = IncludeLaunchDescription(
        PythonLaunchDescriptionSource(
            PathJoinSubstitution([FindPackageShare('slam_toolbox'), 'launch', 'online_async_launch.py'])
        ),
        launch_arguments={
            'use_sim_time': 'false',
            'autostart': 'true',
            'use_lifecycle_manager': 'false',
            'slam_params_file': PathJoinSubstitution([nav_share, 'config', 'slam_toolbox.yaml']),
        }.items(),
    )

    nav2_launch = IncludeLaunchDescription(
        PythonLaunchDescriptionSource(
            PathJoinSubstitution([FindPackageShare('nav2_bringup'), 'launch', 'navigation_launch.py'])
        ),
        launch_arguments={
            'use_sim_time': 'false',
            'autostart': 'true',
            'params_file': PathJoinSubstitution([nav_share, 'config', 'nav2_a2.yaml']),
            'use_composition': 'False',
            'log_level': 'warn',
        }.items(),
    )

    rviz = Node(
        package='rviz2',
        executable='rviz2',
        output='screen',
        arguments=['-d', PathJoinSubstitution([nav_share, 'rviz', 'slam_nav2.rviz'])],
    )

    # Let the simulator and odom bridge publish odom->base_link before SLAM/Nav2 start.
    return LaunchDescription([
        sim_launch,
        TimerAction(period=5.0, actions=[slam_launch, nav2_launch, rviz]),
    ])
