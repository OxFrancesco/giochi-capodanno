# . gpu.sh: lets Bloodshot use the NVIDIA card on a Colab machine. Colab has the driver but doesn't register it for Vulkan.
# Source it before every render, then set BLOODSHOT_TRACE=wgpu. Check with: vulkaninfo --summary | grep deviceName
mkdir -p /usr/share/vulkan/icd.d
echo '{"file_format_version":"1.0.1","ICD":{"library_path":"/usr/lib64-nvidia/libEGL_nvidia.so.0","api_version":"1.4.312"}}' > /usr/share/vulkan/icd.d/nvidia_icd.json
export LD_LIBRARY_PATH=/usr/lib64-nvidia:${LD_LIBRARY_PATH:-} VK_DRIVER_FILES=/usr/share/vulkan/icd.d/nvidia_icd.json
