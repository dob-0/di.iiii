if status is-interactive
    set -g fish_greeting
    starship init fish | source
    zoxide init fish | source
    alias ls 'eza'
    alias cat 'bat --plain --paging=never'
end
