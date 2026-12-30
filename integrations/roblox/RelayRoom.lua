local HttpService = game:GetService("HttpService")
local Selection = game:GetService("Selection")
local ScriptEditor = game:GetService("ScriptEditorService")
local History = game:GetService("ChangeHistoryService")
local toolbar = plugin:CreateToolbar("Relay Room")
local button = toolbar:CreateButton("Relay Room", "Open the Relay Room code handoff", "")
local info = DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Right, false, false, 320, 340, 250, 260)
local widget = plugin:CreateDockWidgetPluginGui("RelayRoomBridge", info)
widget.Title = "Relay Room"

local function label(text, y, height)
    local item = Instance.new("TextLabel")
    item.BackgroundTransparency = 1
    item.TextColor3 = Color3.fromRGB(225, 235, 228)
    item.TextWrapped = true
    item.TextXAlignment = Enum.TextXAlignment.Left
    item.Text = text
    item.Position = UDim2.new(0, 12, 0, y)
    item.Size = UDim2.new(1, -24, 0, height)
    item.Parent = widget
    return item
end
local background = Instance.new("Frame")
background.BackgroundColor3 = Color3.fromRGB(30, 43, 35)
background.Size = UDim2.fromScale(1, 1)
background.Parent = widget
label("Paste the temporary token from Relay Room.", 8, 35)
local token = Instance.new("TextBox")
token.PlaceholderText = "Pairing token"
token.ClearTextOnFocus = false
token.Text = ""
token.Position = UDim2.new(0, 12, 0, 48)
token.Size = UDim2.new(1, -24, 0, 30)
token.Parent = widget
local send = Instance.new("TextButton")
send.Text = "Send selected script"
send.Position = UDim2.new(0, 12, 0, 90)
send.Size = UDim2.new(1, -24, 0, 32)
send.Parent = widget
local apply = Instance.new("TextButton")
apply.Text = "Apply approved edit to selection"
apply.Position = UDim2.new(0, 12, 0, 128)
apply.Size = UDim2.new(1, -24, 0, 32)
apply.Parent = widget
local tree = Instance.new("TextButton")
tree.Text = "Send script explorer inventory"
tree.Position = UDim2.new(0, 12, 0, 166)
tree.Size = UDim2.new(1, -24, 0, 32)
tree.Parent = widget
local status = label("Select a script in Explorer.", 205, 70)
local function request(endpoint, payload)
    local result = HttpService:RequestAsync({
        Url = "http://127.0.0.1:32147/" .. endpoint, Method = "POST",
        Headers = {["Content-Type"] = "application/json", ["X-Relay-Token"] = token.Text},
        Body = HttpService:JSONEncode(payload)
    })
    if not result.Success then error("Bridge returned " .. result.StatusCode) end
    return HttpService:JSONDecode(result.Body)
end
local function selectedScript()
    local selected = Selection:Get()
    if #selected == 1 and selected[1]:IsA("LuaSourceContainer") then return selected[1] end
    return nil
end
button.Click:Connect(function() widget.Enabled = not widget.Enabled end)
send.MouseButton1Click:Connect(function()
    local selected = Selection:Get()
    if #selected ~= 1 or not selected[1]:IsA("LuaSourceContainer") then
        status.Text = "Select exactly one script in Explorer."
        return
    end
    if #token.Text ~= 64 then status.Text = "Paste the pairing token first." return end
    local ok, result = pcall(function()
        local source = ScriptEditor:GetEditorSource(selected[1])
        if #source > 80000 then error("Script exceeds 80 KB") end
        return request("context", {name = selected[1].Name .. ".luau", text = source,
            target = {kind = "studio", path = selected[1]:GetFullName()}})
    end)
    if ok then
        status.Text = "Script added to Relay Room."
    else
        status.Text = "Could not send. Check the bridge, token and Studio permissions."
    end
end)
apply.MouseButton1Click:Connect(function()
    local scriptObject = selectedScript()
    if not scriptObject then status.Text = "Select one script first." return end
    local ok, err = pcall(function()
        local changes = request("changes", {path = scriptObject:GetFullName()})
        if #changes == 0 then status.Text = "No approved edits for this script." return end
        local change = changes[1]
        local applied = false
        History:SetWaypoint("Before Relay Room edit")
        ScriptEditor:UpdateSourceAsync(scriptObject, function(current)
            if current ~= change.before then applied = false return current end
            applied = true
            return change.after
        end)
        if not applied then status.Text = "Script changed. Create a new proposal." return end
        History:SetWaypoint("Relay Room edit")
        request("ack", {id = change.id})
        status.Text = "Approved edit applied."
    end)
    if not ok then status.Text = "Could not apply edit: " .. tostring(err) end
end)
tree.MouseButton1Click:Connect(function()
    local ok, err = pcall(function()
        local paths = {}
        for _, item in ipairs(game:GetDescendants()) do
            if item:IsA("LuaSourceContainer") then
                table.insert(paths, item:GetFullName())
                if #paths >= 500 then break end
            end
        end
        request("context", {name = "studio-script-inventory.json", text = HttpService:JSONEncode(paths)})
    end)
    status.Text = ok and "Script inventory sent." or ("Could not send: " .. tostring(err))
end)
