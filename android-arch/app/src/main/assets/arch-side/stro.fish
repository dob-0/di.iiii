# di.stro's command line on a phone: our rings when a line opens, and a prompt that leaves a narrow screen to the command.
# It comes with each version of the app. Your own settings go in ~/.config/fish/ and win over these.
function fish_greeting
    status is-login; and fastfetch
end

function fish_prompt
    set -l arrow (test $status = 0; and echo cyan; or echo red)
    printf '%s%s%s ❯%s ' (set_color white) (prompt_pwd) (set_color $arrow) (set_color normal)
end
