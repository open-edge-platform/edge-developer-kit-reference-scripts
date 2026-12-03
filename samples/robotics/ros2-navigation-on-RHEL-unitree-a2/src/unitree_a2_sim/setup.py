# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

from glob import glob

from setuptools import find_packages, setup

package_name = 'unitree_a2_sim'

setup(
    name=package_name,
    version='0.1.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages', ['resource/' + package_name]),
        ('share/' + package_name, ['package.xml']),
        ('share/' + package_name + '/launch', glob('launch/*.py')),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='you',
    maintainer_email='you@example.com',
    description='Hardware-free simulation of the Unitree A2 for demos.',
    license='Apache-2.0',
    entry_points={
        'console_scripts': [
            'a2_sim = unitree_a2_sim.a2_sim:main',
        ],
    },
)
