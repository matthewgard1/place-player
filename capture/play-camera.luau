local http = game:GetService("HttpService")
local shot = http:JSONDecode(SHOT_JSON)
local camera = workspace.CurrentCamera
local function vector(xyz)
    return Vector3.new(table.unpack(xyz))
end
local function xyz(v)
    return {v.X, v.Y, v.Z}
end

if shot.camera then
    local lock = shot.camera
    camera.CameraType = Enum.CameraType.Scriptable
    camera.FieldOfView = lock.verticalFov or 65
    camera.CFrame = CFrame.lookAt(vector(lock.eye), vector(lock.target), lock.up and vector(lock.up) or Vector3.yAxis)
    camera.Focus = CFrame.new(vector(lock.target))
elseif shot.mode == "landmark" then
    local subject
    if string.find(shot.subject, ".", 1, true) then
        subject = workspace
        for _, name in string.split(shot.subject, ".") do
            subject = subject and subject:FindFirstChild(name)
        end
    else
        for _, instance in workspace:GetDescendants() do
            if instance.Name:lower() == shot.subject:lower() then
                assert(not subject, "Ambiguous landmark: " .. shot.subject)
                subject = instance
            end
        end
    end
    assert(subject, "Missing landmark: " .. shot.subject)
    local target, extent
    if subject:IsA("BasePart") then
        target, extent = subject.Position, subject.Size
    elseif subject:IsA("Model") then
        local bounds
        bounds, extent = subject:GetBoundingBox()
        target = bounds.Position
    elseif subject:IsA("Attachment") then
        target = subject.WorldPosition
    else
        error("Landmark has no frameable geometry")
    end
    local offset = shot.offset and vector(shot.offset) or Vector3.new(9, 8, 13)
    if extent and not shot.offset then
        offset = offset.Unit * math.max(2, 0.6 * extent.Magnitude / math.sin(math.rad(55 / 2)))
    end
    camera.CameraType = Enum.CameraType.Scriptable
    camera.FieldOfView = 55
    camera.CFrame = CFrame.lookAt(target + offset, target)
    camera.Focus = CFrame.new(target)
end

local eye = camera.CFrame.Position
local target = camera.Focus.Position
if (target - eye).Magnitude < 0.001 or (target - eye).Unit:Dot(camera.CFrame.LookVector) < 0.999 then
    target = eye + camera.CFrame.LookVector * 10
end
print("PLACE_PLAYER_CAMERA " .. http:JSONEncode({
    eye = xyz(eye),
    target = xyz(target),
    up = xyz(camera.CFrame.UpVector),
    verticalFov = camera.FieldOfView,
    viewport = shot.viewport,
}))
