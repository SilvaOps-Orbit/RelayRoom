$ErrorActionPreference = 'Stop'
$folder = Join-Path $PSScriptRoot 'integrations/roblox'
$source = [System.IO.File]::ReadAllText((Join-Path $folder 'RelayRoom.lua'))
if ($source.Contains(']]>')) { throw 'Source contains an XML CDATA terminator.' }
$xml = '<?xml version="1.0" encoding="utf-8"?><roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="4"><External>null</External><External>nil</External><Item class="Script" referent="RBX00000000000000000000000000000001"><Properties><string name="Name">Relay Room</string><ProtectedString name="Source"><![CDATA[' + $source + ']]></ProtectedString></Properties></Item></roblox>'
[System.IO.File]::WriteAllText((Join-Path $folder 'RelayRoom.rbxmx'), $xml, [System.Text.UTF8Encoding]::new($false))
