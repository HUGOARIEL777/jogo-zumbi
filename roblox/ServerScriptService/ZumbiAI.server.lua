-- NOITE SOMBRIA
-- Inteligência artificial dos zumbis

local Players = game:GetService("Players")

local zombie = workspace:WaitForChild("Zumbi")
local humanoid = zombie:WaitForChild("Humanoid")
local root = zombie:WaitForChild("HumanoidRootPart")

local DISTANCIA_ATAQUE = 4
local DANO = 10
local INTERVALO_ATAQUE = 1
local ultimoAtaque = 0

while humanoid.Health > 0 do
    local alvo = nil
    local menorDistancia = math.huge

    for _, player in ipairs(Players:GetPlayers()) do
        local character = player.Character
        local targetRoot = character and character:FindFirstChild("HumanoidRootPart")
        local targetHumanoid = character and character:FindFirstChild("Humanoid")

        if targetRoot and targetHumanoid and targetHumanoid.Health > 0 then
            local distancia = (targetRoot.Position - root.Position).Magnitude

            if distancia < menorDistancia then
                menorDistancia = distancia
                alvo = character
            end
        end
    end

    if alvo then
        local targetRoot = alvo:FindFirstChild("HumanoidRootPart")
        local targetHumanoid = alvo:FindFirstChild("Humanoid")

        if menorDistancia > DISTANCIA_ATAQUE then
            humanoid:MoveTo(targetRoot.Position)
        elseif os.clock() - ultimoAtaque >= INTERVALO_ATAQUE then
            targetHumanoid:TakeDamage(DANO)
            ultimoAtaque = os.clock()
        end
    end

    task.wait(0.5)
end
