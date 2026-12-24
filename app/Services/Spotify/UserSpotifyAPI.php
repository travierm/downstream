<?php

namespace App\Services\Spotify;

use SpotifyWebAPI\SpotifyWebAPI;
use SpotifyWebAPI\SpotifyWebAPIAuthException;
use SpotifyWebAPI\SpotifyWebAPIException;

class UserSpotifyAPI extends SpotifyWebAPI
{
    /**
     * Refresh the user's token and retry once on any 401.
     *
     * The SDK's auto_refresh option compares the exact error message, which Spotify
     * changed in 2026 and documents as unstable. Leave that option off here.
     */
    protected function sendRequest($method, $uri, $parameters = [], $headers = [])
    {
        try {
            return parent::sendRequest($method, $uri, $parameters, $headers);
        } catch (SpotifyWebAPIException $e) {
            if ($e instanceof SpotifyWebAPIAuthException || $e->getCode() !== 401) {
                throw $e;
            }

            if (! $this->session->refreshAccessToken()) {
                throw $e;
            }

            return parent::sendRequest($method, $uri, $parameters, $headers);
        }
    }
}
