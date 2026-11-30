# FloraLeaf speech helper (Windows): System.Speech, the offline engine built into Windows.
# Run by speech.rs with FL_MODE = voices | speak | recognizers | transcribe.
# Prints "P <seconds>" progress lines, then "R <json>" on success or "E <message>" on failure.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
function Out-Line([string]$s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }
try {
    Add-Type -AssemblyName System.Speech
    switch ($env:FL_MODE) {
        'voices' {
            $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
            $list = @(foreach ($v in $s.GetInstalledVoices()) {
                if ($v.Enabled) { [ordered]@{ name = $v.VoiceInfo.Name; culture = $v.VoiceInfo.Culture.Name; gender = $v.VoiceInfo.Gender.ToString() } }
            })
            $s.Dispose()
            Out-Line ('R ' + (ConvertTo-Json -InputObject $list -Compress -Depth 3))
        }
        'speak' {
            $text = [IO.File]::ReadAllText($env:FL_TEXT_FILE, [Text.Encoding]::UTF8)
            $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
            try {
                if ($env:FL_VOICE) {
                    if (-not ($s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Name -eq $env:FL_VOICE })) {
                        throw ('The voice "' + $env:FL_VOICE + '" is not installed')
                    }
                    $s.SelectVoice($env:FL_VOICE)
                }
                $s.Rate = [int]$env:FL_RATE
                $s.Volume = 100
                $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 48000, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Mono)
                $s.SetOutputToWaveFile($env:FL_OUT, $format)
                $s.Speak($text)
                $s.SetOutputToNull()
            } finally { $s.Dispose() }
            Out-Line 'R null'
        }
        'recognizers' {
            $list = @(foreach ($r in [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()) {
                [ordered]@{ name = $r.Name; culture = $r.Culture.Name }
            })
            Out-Line ('R ' + (ConvertTo-Json -InputObject $list -Compress -Depth 3))
        }
        'transcribe' {
            $culture = $env:FL_CULTURE
            if (-not ([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -eq $culture })) {
                throw ('No offline speech recogniser for ' + $culture + ' is installed in Windows')
            }
            $phrases = New-Object System.Collections.ArrayList
            $e = New-Object System.Speech.Recognition.SpeechRecognitionEngine (New-Object System.Globalization.CultureInfo $culture)
            try {
                $e.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
                $e.SetInputToWaveFile($env:FL_WAV)
                $e.InitialSilenceTimeout = [TimeSpan]::FromHours(4)
                $e.BabbleTimeout = [TimeSpan]::FromHours(4)
                $e.EndSilenceTimeout = [TimeSpan]::FromSeconds(0.4)
                # The engine's own position stays at zero for file input, and asking again after
                # the end throws, so progress comes from each result's end time and a throw means done.
                $nulls = 0
                while ($true) {
                    try { $r = $e.Recognize() } catch { break }
                    if ($null -eq $r) { $nulls++; if ($nulls -ge 3) { break } else { continue } }
                    $nulls = 0
                    $words = New-Object System.Collections.ArrayList
                    foreach ($w in $r.Words) {
                        try {
                            $a = $r.GetAudioForWordRange($w, $w)
                            [void]$words.Add([ordered]@{ t = $w.Text; s = $a.AudioPosition.TotalSeconds; d = $a.Duration.TotalSeconds })
                        } catch { }
                    }
                    [void]$phrases.Add([ordered]@{
                        text = $r.Text; start = $r.Audio.AudioPosition.TotalSeconds; dur = $r.Audio.Duration.TotalSeconds
                        conf = [double]$r.Confidence; words = @($words)
                    })
                    Out-Line ('P ' + ($r.Audio.AudioPosition + $r.Audio.Duration).TotalSeconds.ToString([Globalization.CultureInfo]::InvariantCulture))
                }
            } finally { $e.Dispose() }
            Out-Line ('R ' + (ConvertTo-Json -InputObject @($phrases) -Compress -Depth 6))
        }
        default { throw ('Unknown mode ' + $env:FL_MODE) }
    }
} catch {
    Out-Line ('E ' + $_.Exception.Message)
}
