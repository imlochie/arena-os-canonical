$ErrorActionPreference = 'Stop'
$score = Get-Content (Join-Path $PSScriptRoot 'score.json') -Raw | ConvertFrom-Json
foreach ($id in 'A','B') {
    $part = $score.$id
    $singer = New-Object -ComObject SAPI.SpVoice
    $token = $singer.GetVoices() | Where-Object { $_.GetDescription().Contains($part.voice) }
    if (!$token) { throw "Local voice unavailable" }
    $singer.Voice = $token
    $singer.Rate = -1
    $path = Join-Path $PSScriptRoot ("words/" + $id)
    New-Item -Path $path -ItemType Directory -Force | Out-Null
    $words = foreach ($line in $part.lines) { $line[1].ToLowerInvariant().Split(' ') }
    foreach ($word in ($words | Sort-Object -Unique)) {
        if ($word -notmatch '^[a-z]+$') { throw "Expected a single word" }
        $file = Join-Path $path ($word + '.wav')
        $out = New-Object -ComObject SAPI.SpFileStream
        $out.Format.Type = 22
        $out.Open($file,3,$false)
        try { $singer.AudioOutputStream = $out; $null = $singer.Speak($word,0) }
        finally { $out.Close() }
    }
    Write-Output "$id rendered with $($token.GetDescription())"
}
