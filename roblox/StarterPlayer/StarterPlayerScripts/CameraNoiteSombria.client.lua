
-- NOITE SOMBRIA
-- Sistema de câmera em primeira pessoa

local Players = game:GetService("Players")

local player = Players.LocalPlayer

-- Bloqueia a câmera em primeira pessoa
player.CameraMode = Enum.CameraMode.LockFirstPerson

local function configurarPersonagem(character)
    local humanoid = character:WaitForChild("Humanoid")

    humanoid.WalkSpeed = 16
    humanoid.UseJumpPower = true
    humanoid.JumpPower = 50
end

if player.Character then
    configurarPersonagem(player.Character)
end

player.CharacterAdded:Connect(configurarPersonagem)

print("Noite Sombria: câmera preparada!")
